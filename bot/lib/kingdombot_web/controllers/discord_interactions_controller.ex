defmodule KingdombotWeb.DiscordInteractionsController do
  use KingdombotWeb, :controller

  alias Kingdombot.Discord.Interactions
  alias Kingdombot.Discord.Signature

  @max_body_length 1_000_000

  def create(conn, _params) do
    public_key = Application.get_env(:kingdombot, :discord_public_key)

    if public_key in [nil, ""] do
      Kingdombot.Sentry.count("discord.interactions.rejected", %{reason: "not_configured"})

      conn
      |> put_status(:service_unavailable)
      |> json(%{error: "Discord interactions are not configured."})
    else
      read_and_handle(conn, public_key)
    end
  end

  defp read_and_handle(conn, public_key) do
    case read_body(conn, length: @max_body_length) do
      {:ok, body, conn} ->
        timestamp = header(conn, "x-signature-timestamp")
        signature = header(conn, "x-signature-ed25519")

        if Signature.valid?(public_key, timestamp, body, signature) do
          respond(conn, body)
        else
          Kingdombot.Sentry.count("discord.interactions.rejected", %{reason: "invalid_signature"})

          conn
          |> put_status(:unauthorized)
          |> json(%{error: "Invalid request signature."})
        end

      {:more, _partial, conn} ->
        Kingdombot.Sentry.count("discord.interactions.rejected", %{reason: "too_large"})

        conn
        |> put_status(:payload_too_large)
        |> json(%{error: "Request body is too large."})

      {:error, _reason} ->
        Kingdombot.Sentry.count("discord.interactions.rejected", %{reason: "body_read_error"})

        conn
        |> put_status(:bad_request)
        |> json(%{error: "Could not read request body."})
    end
  end

  defp respond(conn, body) do
    case Jason.decode(body) do
      {:ok, payload} when is_map(payload) ->
        conn
        |> put_resp_header("cache-control", "no-store")
        |> json(Interactions.handle(payload, defer_modal_submits: true, source: :http))

      _ ->
        Kingdombot.Sentry.count("discord.interactions.rejected", %{reason: "invalid_json"})

        conn
        |> put_status(:bad_request)
        |> json(%{error: "Invalid JSON payload."})
    end
  end

  defp header(conn, name) do
    conn |> get_req_header(name) |> List.first()
  end
end
