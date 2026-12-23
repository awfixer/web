defmodule KingdombotWeb.Parsers do
  @moduledoc """
  Parses request bodies except for Discord's interactions endpoint.

  Discord signs the exact raw request body, so the interactions controller reads
  the body itself before verifying the Ed25519 signature.
  """

  @behaviour Plug

  @interactions_path "/api/discord/interactions"

  # Stash the exact bytes so HMAC-verified routes (bot API) can sign over the
  # request body like the interactions endpoint. `:body_reader` wraps the
  # default `read_body/2`; bodies stream in chunks, so accumulate the assigns
  # across reads — by the final `:ok` the assign holds the complete body.
  @parser_opts Plug.Parsers.init(
                 parsers: [:urlencoded, :multipart, :json],
                 pass: ["*/*"],
                 json_decoder: Phoenix.json_library(),
                 body_reader: {__MODULE__, :read_body, []}
               )

  @doc """
  `Plug.Parsers` `:body_reader`: reads the body and keeps the raw bytes on the
  conn for handlers that authenticate over the body.
  """
  def read_body(conn, opts) do
    case Plug.Conn.read_body(conn, opts) do
      {:ok, body, conn} -> {:ok, body, stash(conn, body)}
      {:more, partial, conn} -> {:more, partial, stash(conn, partial)}
      {:error, _reason} = error -> error
    end
  end

  defp stash(conn, partial) when is_binary(partial) do
    Plug.Conn.assign(conn, :raw_body, (conn.assigns[:raw_body] || "") <> partial)
  end

  @impl true
  def init(opts), do: opts

  @impl true
  def call(%Plug.Conn{request_path: @interactions_path} = conn, _opts), do: conn

  def call(conn, _opts), do: Plug.Parsers.call(conn, @parser_opts)
end
