defmodule Kingdombot.Accounts.OAuth do
  @moduledoc """
  Shared helpers for the OAuth 2.0 authorization-code providers.
  """

  @spec redirect_uri(String.t()) :: String.t()
  def redirect_uri(path) when is_binary(path) do
    base =
      Application.get_env(:kingdombot, :oauth_callback_base_url) ||
        Application.get_env(:kingdombot, :dashboard_url) || "https://discordbot.acw.rest"

    String.trim_trailing(base, "/") <> path
  end

  @spec authorize_url(String.t(), keyword() | map()) :: String.t()
  def authorize_url(base_url, params) when is_binary(base_url) do
    base_url <> "?" <> URI.encode_query(params)
  end

  @spec decode_json(binary() | nil) :: {:ok, map()} | {:error, :invalid_json}
  def decode_json(body) when is_binary(body) do
    case Jason.decode(body) do
      {:ok, map} when is_map(map) -> {:ok, map}
      _ -> {:error, :invalid_json}
    end
  end

  def decode_json(_body), do: {:error, :invalid_json}

  @doc """
  Extracts a provider's machine-readable OAuth error code without returning
  error descriptions or response bodies (which can include sensitive data).
  """
  @spec error_code(binary() | nil) :: String.t() | nil
  def error_code(body) do
    case decode_json(body) do
      {:ok, %{"error" => error}} when is_binary(error) ->
        error

      {:ok, %{"error" => %{"code" => code}}} when is_binary(code) or is_integer(code) ->
        to_string(code)

      _ ->
        nil
    end
  end

  @doc """
  Case-insensitively reads a response header from the list or map form used by
  HTTP adapters.
  """
  @spec header(map(), String.t()) :: String.t() | nil
  def header(%{headers: headers}, name) when is_list(headers) and is_binary(name) do
    target = String.downcase(name)

    Enum.find_value(headers, fn
      {key, value} when is_binary(key) and is_binary(value) ->
        if String.downcase(key) == target, do: value

      _other ->
        nil
    end)
  end

  def header(%{headers: headers}, name) when is_map(headers) and is_binary(name) do
    target = String.downcase(name)

    Enum.find_value(headers, fn {key, value} ->
      if is_binary(value) and String.downcase(to_string(key)) == target, do: value
    end)
  end

  def header(_response, _name), do: nil

  @doc "Parses a numeric Retry-After header (seconds)."
  @spec retry_after_seconds(map()) :: non_neg_integer() | nil
  def retry_after_seconds(response) do
    case header(response, "retry-after") do
      nil ->
        nil

      raw ->
        raw = String.trim(raw)

        case Integer.parse(raw) do
          {seconds, ""} when seconds >= 0 ->
            seconds

          _other ->
            case Float.parse(raw) do
              {seconds, ""} when seconds >= 0 -> ceil(seconds)
              _other -> nil
            end
        end
    end
  end

  @spec user_agent() :: String.t()
  def user_agent, do: "Kingdombot/0.1"

  @spec present?(term()) :: boolean()
  def present?(value), do: is_binary(value) and String.trim(value) != ""
end
