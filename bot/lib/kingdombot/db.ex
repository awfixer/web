defmodule Kingdombot.DB do
  @moduledoc """
  Thin Postgrex pool wrapper for the bot's Neon Postgres database.

  Linked accounts and sticky role assignments are shared by every Fly Machine,
  so they live in Postgres instead of a per-Machine JSON file. The pool is
  started only when `DATABASE_URL` (or `:database_url` app env) is configured;
  tests and local dev without Postgres keep using the in-memory/file fallbacks.
  """

  require Logger

  @pool_size 5

  @spec child_spec(keyword()) :: Supervisor.child_spec()
  def child_spec(opts) do
    %{
      id: __MODULE__,
      start: {__MODULE__, :start_link, [opts]},
      type: :supervisor
    }
  end

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    name = Keyword.get(opts, :name, __MODULE__)
    url = Keyword.get(opts, :url, Application.get_env(:kingdombot, :database_url))

    start_pool(name, url)
  end

  @doc "Returns true when a database URL is configured."
  @spec configured?() :: boolean()
  def configured? do
    case Application.get_env(:kingdombot, :database_url) do
      url when is_binary(url) and url != "" -> true
      _other -> false
    end
  end

  @doc "Runs a parameterized SQL query against the shared pool."
  @spec query(String.t(), list(), keyword()) ::
          {:ok, Postgrex.Result.t()} | {:error, term()}
  def query(sql, params \\ [], opts \\ []) when is_binary(sql) and is_list(params) do
    server = Keyword.get(opts, :server, __MODULE__)

    try do
      case Postgrex.query(server, sql, params, Keyword.drop(opts, [:server])) do
        {:ok, %Postgrex.Result{} = result} ->
          {:ok, result}

        {:error, reason} ->
          {:error, reason}
      end
    rescue
      exception ->
        {:error, exception}
    catch
      kind, reason ->
        {:error, {kind, reason}}
    end
  end

  @doc false
  def parse_url(url) when is_binary(url) do
    uri = URI.parse(url)

    {username, password} =
      case uri.userinfo do
        nil ->
          {nil, nil}

        userinfo ->
          case String.split(userinfo, ":", parts: 2) do
            [user, pass] -> {URI.decode(user), URI.decode(pass)}
            [user] -> {URI.decode(user), nil}
          end
      end

    query = URI.decode_query(uri.query || "")

    [
      hostname: uri.host,
      port: uri.port || 5432,
      username: username,
      password: password,
      database: uri.path |> to_string() |> String.trim_leading("/"),
      ssl: ssl_option(query),
      channel_binding: channel_binding_option(query),
      prepare: :unnamed,
      pool_size: @pool_size,
      queue_target: 5_000,
      queue_interval: 10_000
    ]
    |> Enum.reject(fn {_key, value} -> is_nil(value) end)
  end

  defp ssl_option(%{"sslmode" => "disable"}), do: false
  defp ssl_option(_query), do: true

  defp channel_binding_option(%{"channel_binding" => "require"}), do: :require
  defp channel_binding_option(%{"channel_binding" => "disable"}), do: :disable
  defp channel_binding_option(_query), do: :prefer

  defp start_pool(name, url) when is_binary(url) and url != "" do
    opts =
      url
      |> parse_url()
      |> Keyword.put(:name, name)
      |> Keyword.put(:parameters, application_name: "kingdombot")

    Postgrex.start_link(opts)
  end

  defp start_pool(_name, _url) do
    Logger.warning("DATABASE_URL is not configured; database pool not started")
    :ignore
  end
end
