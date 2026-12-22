defmodule KingdombotWeb.Parsers do
  @moduledoc """
  Parses request bodies except for Discord's interactions endpoint.

  Discord signs the exact raw request body, so the interactions controller reads
  the body itself before verifying the Ed25519 signature.
  """

  @behaviour Plug

  @interactions_path "/api/discord/interactions"

  @parser_opts Plug.Parsers.init(
                 parsers: [:urlencoded, :multipart, :json],
                 pass: ["*/*"],
                 json_decoder: Phoenix.json_library()
               )

  @impl true
  def init(opts), do: opts

  @impl true
  def call(%Plug.Conn{request_path: @interactions_path} = conn, _opts), do: conn

  def call(conn, _opts), do: Plug.Parsers.call(conn, @parser_opts)
end
