defmodule KingdombotWeb.HealthController do
  use KingdombotWeb, :controller

  alias Kingdombot.Status

  def show(conn, _params) do
    conn
    |> put_resp_header("cache-control", "no-store")
    |> json(Status.summary())
  end
end
