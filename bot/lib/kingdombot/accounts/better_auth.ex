defmodule Kingdombot.Accounts.BetterAuth do
  @moduledoc """
  Validates the shared Better Auth session cookie (Domain=.acw.rest) against
  the accounts Worker. Used to gate the bot status page; only an
  MFA-verified session is accepted.
  """

  alias Kingdombot.HTTP

  @timeout_ms 5_000

  @spec accounts_url() :: String.t() | nil
  def accounts_url do
    case Application.get_env(:kingdombot, :accounts_url) do
      value when is_binary(value) and value != "" -> String.trim_trailing(value, "/")
      _other -> nil
    end
  end

  @spec verify_session(String.t() | nil) ::
          {:ok, %{id: String.t() | nil, name: String.t() | nil, email: String.t() | nil}}
          | {:error, :unauthenticated | :not_configured | {:network, term()}}
  def verify_session(cookie_header) when is_binary(cookie_header) and cookie_header != "" do
    case accounts_url() do
      nil ->
        {:error, :not_configured}

      base ->
        url = base <> "/api/auth/get-session"

        headers = [
          {"accept", "application/json"},
          {"cookie", cookie_header},
          {"user-agent", "Kingdombot/0.1"}
        ]

        case HTTP.get(url, headers, timeout: @timeout_ms) do
          {:ok, %{status: 200, body: body}} ->
            parse_session(body)

          {:ok, %{status: _status}} ->
            {:error, :unauthenticated}

          {:error, reason} ->
            {:error, {:network, reason}}
        end
    end
  end

  def verify_session(_cookie_header), do: {:error, :unauthenticated}

  defp parse_session(body) when is_binary(body) do
    case Jason.decode(body) do
      {:ok, %{"user" => user, "session" => session} = _map}
      when is_map(user) and is_map(session) ->
        if session["mfaVerified"] == true do
          {:ok,
           %{
             id: text(user["id"]),
             name: text(user["name"]),
             email: text(user["email"])
           }}
        else
          {:error, :unauthenticated}
        end

      _other ->
        {:error, :unauthenticated}
    end
  end

  defp parse_session(_body), do: {:error, :unauthenticated}

  defp text(value) when is_binary(value) and value != "", do: value
  defp text(_value), do: nil
end
