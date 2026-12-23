defmodule Kingdombot.Sentry do
  @moduledoc """
  Observability helpers for the bot's Better Stack integration.

  The Sentry Elixir SDK is kept only as Better Stack's Sentry-compatible error
  reporter (with `before_send` scrubbing and Discord context/breadcrumbs).
  OpenTelemetry spans export to the Better Stack OTLP traces endpoint;
  `count/distribution/gauge` feed the OTLP metrics exporter in
  `Kingdombot.Telemetry.Exporter`. Structured logs go through
  `Kingdombot.Telemetry.LoggerHandler` to Better Stack's OTLP logs endpoint.

  Configuration lives in `config/config.exs` and `config/runtime.exs`.
  """

  require OpenTelemetry.Tracer, as: Tracer

  alias Kingdombot.Discord.Ids
  alias Kingdombot.Status

  @sensitive_key_pattern ~r/(token|secret|password|passwd|pwd|auth|signature|cookie|credential|api[_-]?key|private[_-]?key)/i
  @redacted "[Filtered]"

  @context_logger_keys [
    :discord_source,
    :discord_interaction_type,
    :discord_command,
    :discord_guild_id,
    :discord_channel_id,
    :discord_user_id,
    :discord_role_id,
    :discord_operation,
    :discord_response_type,
    :interaction_id
  ]

  @doc """
  Scrubs credential-like fields from Sentry error events and attaches the
  active OpenTelemetry trace context for Better Stack correlation.

  `Sentry.PlugContext` already scrubs HTTP request data; this adds a final
  guard for extra context, breadcrumbs, tags, user data, and arbitrary maps
  attached by integrations.
  """
  @spec before_send(Sentry.Event.t()) :: Sentry.Event.t()
  def before_send(%Sentry.Event{} = event) do
    event
    |> Map.update!(:extra, &scrub_value/1)
    |> Map.update!(:tags, &scrub_value/1)
    |> Map.update!(:contexts, &scrub_value/1)
    |> Map.update!(:user, &scrub_value/1)
    |> Map.update!(:request, &scrub_value/1)
    |> Map.update!(:breadcrumbs, &scrub_value/1)
    |> put_trace_context()
  end

  defp put_trace_context(event) do
    case OpenTelemetry.Tracer.current_span_ctx() do
      :undefined ->
        event

      span_ctx ->
        trace_id = OpenTelemetry.Span.hex_trace_id(span_ctx)
        span_id = OpenTelemetry.Span.hex_span_id(span_ctx)

        if trace_id != "00000000000000000000000000000000" and
             span_id != "0000000000000000" do
          contexts =
            Map.put(event.contexts || %{}, :trace, %{
              trace_id: trace_id,
              span_id: span_id
            })

          %{event | contexts: contexts}
        else
          event
        end
    end
  end

  @doc """
  Extracts Discord interaction metadata from HTTP JSON payloads and Nostrum
  structs and stores it in the current process's Sentry scope.

  Returns the context map so it can be passed across task boundaries.
  """
  @spec set_interaction_context(map() | struct(), keyword()) :: map()
  def set_interaction_context(interaction, opts \\ []) do
    context = interaction_context(interaction, opts)
    apply_context(context)
    context
  end

  @doc """
  Builds a serializable Sentry context map for a Discord interaction.

  Supports both HTTP payloads (string keys) and Nostrum structs. No message
  content, tokens, or command arguments are copied into the context.
  """
  @spec interaction_context(map() | struct() | term(), keyword()) :: map()
  def interaction_context(interaction, opts \\ []) do
    source = opts |> Keyword.get(:source, :gateway) |> to_string()
    interaction_type = interaction_type(interaction)
    type_name = interaction_type_name(interaction_type)
    command = interaction_command(interaction)
    user_id = interaction_user_id(interaction)
    username = interaction_username(interaction)
    guild_id = interaction_guild_id(interaction)
    channel_id = interaction_channel_id(interaction)
    interaction_id = interaction_id(interaction)

    tags =
      %{
        "discord.source" => source,
        "discord.interaction_type" => type_name
      }
      |> maybe_put_tag("discord.command", command)
      |> maybe_put_tag("discord.guild_id", guild_id)
      |> maybe_put_tag("discord.channel_id", channel_id)

    user =
      %{}
      |> maybe_put(:id, user_id)
      |> maybe_put(:username, username)

    extra = %{
      discord: %{
        source: source,
        interaction_id: interaction_id,
        interaction_type: type_name,
        command: command,
        guild_id: guild_id,
        channel_id: channel_id
      }
    }

    logger_metadata =
      %{
        discord_source: source,
        discord_interaction_type: type_name,
        discord_command: command,
        discord_guild_id: guild_id,
        discord_channel_id: channel_id,
        discord_user_id: user_id,
        interaction_id: interaction_id
      }
      |> Enum.reject(fn {_key, value} -> is_nil(value) end)
      |> Map.new()

    breadcrumb = %{
      category: "discord.interaction",
      message: "Received #{type_name} interaction",
      level: :info,
      data: %{
        source: source,
        command: command,
        guild_id: guild_id,
        channel_id: channel_id
      }
    }

    %{
      source: source,
      interaction_type: type_name,
      command: command,
      user_id: user_id,
      username: username,
      guild_id: guild_id,
      channel_id: channel_id,
      interaction_id: interaction_id,
      tags: tags,
      user: user,
      extra: extra,
      logger_metadata: logger_metadata,
      breadcrumb: breadcrumb
    }
  end

  @doc """
  Applies a context map created by `interaction_context/2` to the current
  process. Safe to call in short-lived tasks to keep Sentry metadata attached.
  """
  @spec apply_context(map()) :: :ok
  def apply_context(context) when is_map(context) do
    if map_size(context[:user] || %{}) > 0 do
      Sentry.Context.set_user_context(context.user)
    end

    Sentry.Context.set_tags_context(context.tags || %{})
    Sentry.Context.set_extra_context(context.extra || %{})

    if map_size(context[:logger_metadata] || %{}) > 0 do
      Logger.metadata(context.logger_metadata)
    end

    if is_map(context[:breadcrumb]) do
      Sentry.Context.add_breadcrumb(context.breadcrumb)
    end

    :ok
  end

  @doc """
  Clears Sentry scope data and Discord logger metadata in the current process.

  Long-lived gateway processes call this between events so interaction context
  does not leak into later events.
  """
  @spec clear_context() :: :ok
  def clear_context do
    Sentry.Context.clear_all()

    metadata = Logger.metadata()
    kept = Enum.reject(metadata, fn {key, _value} -> key in @context_logger_keys end)
    Logger.metadata(kept)

    :ok
  end

  @doc """
  Runs `fun` in an OpenTelemetry span. Exceptions are recorded on the span and
  re-raised.
  """
  @spec span(String.t(), map(), (-> result)) :: result when result: term()
  def span(name, attributes \\ %{}, fun)

  def span(name, attributes, fun)
      when is_binary(name) and is_map(attributes) and is_function(fun, 0) do
    attrs = normalize_span_attributes(attributes)

    Tracer.with_span name, %{attributes: attrs} do
      try do
        fun.()
      rescue
        exception ->
          Tracer.record_exception(exception, __STACKTRACE__)
          Tracer.set_status(OpenTelemetry.status(:error, Exception.message(exception)))
          reraise exception, __STACKTRACE__
      catch
        kind, reason ->
          Tracer.set_status(OpenTelemetry.status(:error, inspect(reason)))
          :erlang.raise(kind, reason, __STACKTRACE__)
      end
    end
  end

  @doc """
  Runs `fun` in a new task while preserving the current Sentry context and
  OpenTelemetry trace context.
  """
  @spec start_task((-> any())) :: {:ok, pid()} | {:error, term()}
  def start_task(fun) when is_function(fun, 0) do
    ctx = OpenTelemetry.Ctx.get_current()
    context = current_interaction_context()

    Task.start(fn ->
      if ctx not in [nil, :undefined] do
        OpenTelemetry.Ctx.attach(ctx)
      end

      if map_size(context) > 0 do
        apply_context(context)
      end

      fun.()
    end)
  end

  @doc """
  Adds a Sentry breadcrumb with a consistent shape.
  """
  @spec add_breadcrumb(String.t(), String.t(), map(), atom()) :: :ok
  def add_breadcrumb(category, message, data \\ %{}, level \\ :info)
      when is_binary(category) and is_binary(message) and is_map(data) do
    Sentry.Context.add_breadcrumb(%{
      category: category,
      message: message,
      data: data,
      level: level
    })
  end

  @doc """
  Records a counter with low-cardinality attributes in the Better Stack OTLP
  metrics exporter.
  """
  @spec count(String.t(), map(), number()) :: :ok
  def count(name, attributes \\ %{}, value \\ 1) when is_binary(name) and is_map(attributes) do
    Kingdombot.Telemetry.Exporter.count(name, value, attributes)
  end

  @doc "Records a distribution value as an OTLP histogram."
  @spec distribution(String.t(), number(), map(), String.t() | nil) :: :ok
  def distribution(name, value, attributes \\ %{}, unit \\ nil)
      when is_binary(name) and is_number(value) and is_map(attributes) do
    Kingdombot.Telemetry.Exporter.distribution(name, value, attributes, unit || "1")
  end

  @doc "Records a gauge value."
  @spec gauge(String.t(), number(), map()) :: :ok
  def gauge(name, value, attributes \\ %{})
      when is_binary(name) and is_number(value) and is_map(attributes) do
    Kingdombot.Telemetry.Exporter.gauge(name, value, attributes)
  end

  @doc false
  @spec emit_runtime_metrics() :: :ok
  def emit_runtime_metrics do
    summary = Status.summary()
    connected? = summary.discord.state == :connected

    gauge("kingdombot.discord.gateway.connected", if(connected?, do: 1, else: 0))
    gauge("kingdombot.sticky_roles.count", summary.sticky_roles_count)
    gauge("kingdombot.triggers.count", summary.triggers_count)

    :ok
  rescue
    _ -> :ok
  catch
    _, _ -> :ok
  end

  defp current_interaction_context do
    all = Sentry.Context.get_all()

    %{
      user: all.user,
      tags: all.tags,
      extra: all.extra,
      logger_metadata:
        Logger.metadata()
        |> Keyword.take(@context_logger_keys)
        |> Map.new(),
      breadcrumb: nil
    }
  end

  defp interaction_type(%Nostrum.Struct.Interaction{type: type}), do: type
  defp interaction_type(interaction), do: field(interaction, :type)

  defp interaction_type_name(1), do: "ping"
  defp interaction_type_name(2), do: "application_command"
  defp interaction_type_name(3), do: "message_component"
  defp interaction_type_name(4), do: "autocomplete"
  defp interaction_type_name(5), do: "modal_submit"
  defp interaction_type_name(nil), do: "unknown"
  defp interaction_type_name(other) when is_integer(other), do: "type_#{other}"
  defp interaction_type_name(other) when is_binary(other), do: other
  defp interaction_type_name(_other), do: "unknown"

  defp interaction_command(interaction) do
    data = field(interaction, :data)

    cond do
      is_binary(field(data, :name)) -> field(data, :name)
      is_binary(field(data, :custom_id)) -> field(data, :custom_id)
      true -> nil
    end
  end

  defp interaction_user_id(interaction) do
    user = interaction_user_map(interaction)
    normalize_id(field(user, :id))
  end

  defp interaction_username(interaction) do
    username = field(interaction_user_map(interaction), :username)
    if is_binary(username), do: username, else: nil
  end

  defp interaction_user_map(interaction) do
    member = field(interaction, :member)

    case field(member, :user) do
      user when is_map(user) -> user
      _ -> field(interaction, :user) || %{}
    end
  end

  defp interaction_guild_id(interaction), do: normalize_id(field(interaction, :guild_id))
  defp interaction_channel_id(interaction), do: normalize_id(field(interaction, :channel_id))
  defp interaction_id(interaction), do: normalize_id(field(interaction, :id))

  defp field(%Nostrum.Struct.Interaction{} = interaction, key), do: Map.get(interaction, key)

  defp field(map, key) when is_map(map) do
    case Map.fetch(map, key) do
      {:ok, value} when not is_nil(value) ->
        value

      _ ->
        Map.get(map, Atom.to_string(key))
    end
  end

  defp field(_value, _key), do: nil

  defp normalize_id(nil), do: nil
  defp normalize_id(value) when is_integer(value) and value > 0, do: Integer.to_string(value)
  defp normalize_id(value) when is_binary(value) and value != "", do: value

  defp normalize_id(value) do
    case Ids.parse(value) do
      {:ok, id} -> Integer.to_string(id)
      :error -> nil
    end
  end

  defp maybe_put(map, _key, nil), do: map
  defp maybe_put(map, key, value), do: Map.put(map, key, value)

  defp maybe_put_tag(tags, _key, nil), do: tags
  defp maybe_put_tag(tags, key, value) when is_binary(value), do: Map.put(tags, key, value)
  defp maybe_put_tag(tags, key, value), do: Map.put(tags, key, to_string(value))

  defp normalize_span_attributes(attributes) do
    attributes
    |> Enum.reject(fn {_key, value} -> is_nil(value) end)
    |> Map.new(fn {key, value} -> {to_string(key), span_attribute(value)} end)
  end

  defp span_attribute(value) when is_binary(value) or is_number(value) or is_boolean(value),
    do: value

  defp span_attribute(value) when is_atom(value), do: Atom.to_string(value)
  defp span_attribute(value), do: inspect(value)

  defp scrub_value(struct) when is_struct(struct) do
    scrubbed = struct |> Map.from_struct() |> scrub_value()

    Enum.reduce(scrubbed, struct, fn {key, value}, acc ->
      if Map.has_key?(acc, key), do: Map.put(acc, key, value), else: acc
    end)
  end

  defp scrub_value(map) when is_map(map) do
    Map.new(map, fn {key, value} ->
      if sensitive_key?(key) do
        {key, @redacted}
      else
        {key, scrub_value(value)}
      end
    end)
  end

  defp scrub_value(list) when is_list(list), do: Enum.map(list, &scrub_value/1)
  defp scrub_value(value), do: value

  defp sensitive_key?(key) when is_binary(key), do: Regex.match?(@sensitive_key_pattern, key)
  defp sensitive_key?(key) when is_atom(key), do: sensitive_key?(Atom.to_string(key))
  defp sensitive_key?(_key), do: false
end
