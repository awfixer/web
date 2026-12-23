defmodule Kingdombot.Redis do
  @moduledoc """
  Minimal Upstash Redis REST client (via Finch) for shared coordination.

  The bot uses Redis for the Discord gateway leader lease and the shared
  gateway status shown by followers. Persistent account and role data lives in
  Neon Postgres.
  """

  require Logger

  @default_timeout_ms 2_500

  @type conn :: %{url: String.t(), token: String.t(), finch: atom(), timeout: pos_integer()}

  @doc "Returns the configured Upstash connection map, or nil when unset."
  @spec conn() :: conn() | nil
  def conn do
    case Application.get_env(:kingdombot, :redis) do
      %{url: url, token: token} = config
      when is_binary(url) and url != "" and is_binary(token) and token != "" ->
        %{
          url: String.trim_trailing(url, "/"),
          token: token,
          finch: Map.get(config, :finch, Kingdombot.Finch),
          timeout: Map.get(config, :timeout, @default_timeout_ms)
        }

      _other ->
        nil
    end
  end

  @doc "Runs one Redis command through the Upstash REST API."
  @spec command(conn(), [term()], keyword()) :: {:ok, term()} | {:error, term()}
  def command(%{url: url, token: token} = conn, args, opts \\ []) when is_list(args) do
    finch = Map.get(conn, :finch, Kingdombot.Finch)
    timeout = Keyword.get(opts, :timeout, Map.get(conn, :timeout, @default_timeout_ms))

    headers = [
      {"authorization", "Bearer #{token}"},
      {"content-type", "application/json"}
    ]

    request = Finch.build(:post, url, headers, Jason.encode!(args))

    try do
      case Finch.request(request, finch, receive_timeout: timeout) do
        {:ok, %Finch.Response{status: 200, body: body}} ->
          decode_response(body)

        {:ok, %Finch.Response{status: status, body: body}} ->
          {:error, {:http_status, status, body}}

        {:error, reason} ->
          {:error, reason}
      end
    rescue
      exception -> {:error, exception}
    catch
      kind, reason -> {:error, {kind, reason}}
    end
  end

  @doc """
  Atomically tries to acquire a lease key. Returns `{:ok, true}` when this
  caller now owns it, `{:ok, false}` when another value holds it.
  """
  @spec acquire_lease(conn(), String.t(), String.t(), pos_integer()) ::
          {:ok, boolean()} | {:error, term()}
  def acquire_lease(conn, key, value, ttl_ms) when is_binary(key) and is_binary(value) do
    case command(conn, ["SET", key, value, "NX", "PX", Integer.to_string(ttl_ms)]) do
      {:ok, "OK"} -> {:ok, true}
      {:ok, nil} -> {:ok, false}
      {:ok, other} -> {:ok, other == "OK"}
      {:error, reason} -> {:error, reason}
    end
  end

  @doc """
  Renews a lease only if it is still owned by `value` (atomic Lua script).
  """
  @spec renew_lease(conn(), String.t(), String.t(), pos_integer()) ::
          {:ok, boolean()} | {:error, term()}
  def renew_lease(conn, key, value, ttl_ms) when is_binary(key) and is_binary(value) do
    script =
      "if redis.call(\"GET\", KEYS[1]) == ARGV[1] then " <>
        "return redis.call(\"PEXPIRE\", KEYS[1], ARGV[2]) else return 0 end"

    case command(conn, ["EVAL", script, "1", key, value, Integer.to_string(ttl_ms)]) do
      {:ok, 1} -> {:ok, true}
      {:ok, "1"} -> {:ok, true}
      {:ok, 0} -> {:ok, false}
      {:ok, "0"} -> {:ok, false}
      {:ok, nil} -> {:ok, false}
      {:ok, other} -> {:error, {:unexpected_renew_result, other}}
      {:error, reason} -> {:error, reason}
    end
  end

  @doc "Releases a lease only if it is still owned by `value`."
  @spec release_lease(conn(), String.t(), String.t()) :: :ok | {:error, term()}
  def release_lease(conn, key, value) when is_binary(key) and is_binary(value) do
    script =
      "if redis.call(\"GET\", KEYS[1]) == ARGV[1] then " <>
        "return redis.call(\"DEL\", KEYS[1]) else return 0 end"

    case command(conn, ["EVAL", script, "1", key, value]) do
      {:ok, _result} -> :ok
      {:error, reason} -> {:error, reason}
    end
  end

  @doc "Reads and JSON-decodes a key. Returns `{:ok, term()}` or `:error`."
  @spec get_json(conn(), String.t(), keyword()) :: {:ok, term()} | :error
  def get_json(conn, key, opts \\ []) when is_binary(key) do
    case command(conn, ["GET", key], opts) do
      {:ok, value} when is_binary(value) ->
        case Jason.decode(value) do
          {:ok, decoded} -> {:ok, decoded}
          {:error, _reason} -> :error
        end

      {:ok, nil} ->
        :error

      {:ok, other} ->
        {:ok, other}

      {:error, reason} ->
        Logger.debug("Redis GET #{key} failed: #{inspect(reason)}")
        :error
    end
  end

  @doc "JSON-encodes and stores a key with a TTL in seconds."
  @spec set_json(conn(), String.t(), term(), pos_integer(), keyword()) :: :ok | {:error, term()}
  def set_json(conn, key, value, ttl_seconds, opts \\ [])
      when is_binary(key) and is_integer(ttl_seconds) and ttl_seconds > 0 do
    payload = Jason.encode!(value)

    case command(conn, ["SET", key, payload, "EX", Integer.to_string(ttl_seconds)], opts) do
      {:ok, "OK"} -> :ok
      {:ok, other} -> {:error, {:unexpected_set_result, other}}
      {:error, reason} -> {:error, reason}
    end
  end

  @doc "Clears a key (used on graceful gateway shutdown)."
  @spec delete(conn(), String.t(), keyword()) :: :ok | {:error, term()}
  def delete(conn, key, opts \\ []) when is_binary(key) do
    case command(conn, ["DEL", key], opts) do
      {:ok, _result} -> :ok
      {:error, reason} -> {:error, reason}
    end
  end

  defp decode_response(body) when is_binary(body) do
    case Jason.decode(body) do
      {:ok, %{"result" => result}} -> {:ok, result}
      {:ok, %{"error" => error}} -> {:error, {:upstash_error, error}}
      {:ok, other} -> {:error, {:unexpected_response, other}}
      {:error, reason} -> {:error, {:invalid_json, reason}}
    end
  end

  defp decode_response(other), do: {:error, {:unexpected_response, other}}
end
