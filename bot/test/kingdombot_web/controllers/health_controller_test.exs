defmodule KingdombotWeb.HealthControllerTest do
  use KingdombotWeb.ConnCase

  test "GET /health returns service status", %{conn: conn} do
    conn = get(conn, ~p"/health")

    assert %{
             "status" => "ok",
             "service" => "kingdombot",
             "version" => "0.1.0",
             "uptime_seconds" => uptime,
             "started_at" => started_at,
             "discord" => %{
               "state" => "disabled",
               "bot_enabled" => false,
               "guilds" => 0
             },
             "guild_configured" => true,
             "interactions_configured" => true
           } = json_response(conn, 200)

    assert is_integer(uptime) and uptime >= 0
    assert {:ok, _datetime, _offset} = DateTime.from_iso8601(started_at)
    assert get_resp_header(conn, "cache-control") == ["no-store"]
  end
end
