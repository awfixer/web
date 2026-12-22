defmodule KingdombotWeb.OAuthCallbackController do
  use KingdombotWeb, :controller

  require Logger

  alias Kingdombot.{Accounts, BotApi}
  alias Kingdombot.Accounts.Providers

  @doc """
  Stateless OAuth callback for bot-owned provider links (Spotify, GitHub).
  The signed `state` carries the Discord user id and provider; the browser
  session is not needed because the flow is only started through the
  Better Auth-gated dashboard Worker.
  """
  def callback(conn, %{"provider" => provider_id, "code" => code, "state" => state})
      when is_binary(code) and code != "" do
    with {:ok, provider} <- Providers.get(provider_id),
         {:ok, %{discord_id: discord_id, provider: ^provider_id}} <-
           BotApi.verify_state(state),
         {:ok, link} <- provider.module.connect(code) do
      :ok = Accounts.put_link(discord_id, provider.key, link)
      redirect_to_dashboard(conn, linked: provider.id)
    else
      :error ->
        redirect_to_dashboard(conn, error: "unknown_provider")

      {:ok, _other} ->
        redirect_to_dashboard(conn, error: "expired")

      {:error, :invalid_state} ->
        redirect_to_dashboard(conn, error: "expired")

      {:error, :not_configured} ->
        redirect_to_dashboard(conn, error: "not_configured")

      {:error, :forbidden} ->
        redirect_to_dashboard(conn, error: "forbidden")

      {:error, {:quota_exceeded, _retry_after}} ->
        redirect_to_dashboard(conn, error: "quota_exceeded")

      {:error, :invalid_grant} ->
        redirect_to_dashboard(conn, error: "expired")

      {:error, :unauthorized} ->
        redirect_to_dashboard(conn, error: "unauthorized")

      {:error, reason} ->
        Logger.warning("Bot OAuth callback failed for #{provider_id}: #{inspect(reason)}")
        redirect_to_dashboard(conn, error: "failed")
    end
  end

  def callback(conn, %{"provider" => _provider, "error" => _error}) do
    redirect_to_dashboard(conn, error: "cancelled")
  end

  def callback(conn, _params) do
    redirect_to_dashboard(conn, error: "failed")
  end

  defp redirect_to_dashboard(conn, opts) do
    query =
      cond do
        linked = Keyword.get(opts, :linked) -> %{linked: linked}
        error = Keyword.get(opts, :error) -> %{error: error}
        true -> %{}
      end

    location = dashboard_url() <> "/connections"

    location =
      if map_size(query) == 0 do
        location
      else
        location <> "?" <> URI.encode_query(query)
      end

    conn
    |> put_resp_header("cache-control", "no-store")
    |> redirect(external: location)
  end

  defp dashboard_url do
    (Application.get_env(:kingdombot, :dashboard_url) || "https://dash.acw.rest")
    |> String.trim_trailing("/")
  end
end
