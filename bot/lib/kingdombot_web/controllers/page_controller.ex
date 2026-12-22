defmodule KingdombotWeb.PageController do
  use KingdombotWeb, :controller

  alias Kingdombot.Discord.Commands
  alias Kingdombot.Status

  def home(conn, _params) do
    conn
    |> assign(:page_title, "Kingdombot · Status")
    |> assign(:summary, Status.summary())
    |> assign(:commands, Commands.definitions())
    |> assign(:phoenix_version, to_string(Application.spec(:phoenix, :vsn)))
    |> assign(:auth_user, conn.assigns[:auth_user] || %{})
    |> render(:home)
  end
end
