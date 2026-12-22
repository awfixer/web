defmodule KingdombotWeb.Plugs.BotServiceAuth do
  @moduledoc """
  Authenticates dashboard Worker -> bot API requests with the shared HMAC
  envelope verified by `Kingdombot.BotApi.verify_request/5`. Fails closed when
  `BOT_API_SECRET` is not configured.
  """

  import Plug.Conn

  alias Kingdombot.BotApi

  def init(opts), do: opts

  def call(conn, _opts) do
    timestamp = get_req_header(conn, "x-acw-bot-timestamp") |> List.first()
    signature = get_req_header(conn, "x-acw-bot-signature") |> List.first()
    discord_id = conn.path_params["discord_id"] || ""

    case BotApi.verify_request(
           timestamp,
           signature,
           conn.method,
           conn.request_path,
           discord_id
         ) do
      :ok ->
        conn

      {:error, :not_configured} ->
        conn
        |> put_resp_content_type("application/json")
        |> send_resp(503, Jason.encode!(%{error: "Bot API is not configured."}))
        |> halt()

      {:error, _reason} ->
        conn
        |> put_resp_content_type("application/json")
        |> send_resp(401, Jason.encode!(%{error: "Invalid request signature."}))
        |> halt()
    end
  end
end
