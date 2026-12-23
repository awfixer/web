defmodule Kingdombot.RedisTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Redis

  setup do
    bypass = Bypass.open()

    conn = %{
      url: "http://localhost:#{bypass.port}",
      token: "secret-token",
      finch: Kingdombot.Finch
    }

    %{bypass: bypass, conn: conn}
  end

  test "sends commands with bearer auth and decodes results", %{bypass: bypass, conn: conn} do
    Bypass.expect_once(bypass, "POST", "/", fn conn ->
      assert Plug.Conn.get_req_header(conn, "authorization") == ["Bearer secret-token"]
      {:ok, body, conn} = Plug.Conn.read_body(conn)
      assert Jason.decode!(body) == ["SET", "key", "value", "NX", "PX", "1000"]

      Plug.Conn.resp(conn, 200, Jason.encode!(%{"result" => "OK"}))
    end)

    assert {:ok, true} = Redis.acquire_lease(conn, "key", "value", 1_000)
  end

  test "reports a held lease as not acquired", %{bypass: bypass, conn: conn} do
    Bypass.expect_once(bypass, "POST", "/", fn conn ->
      Plug.Conn.resp(conn, 200, Jason.encode!(%{"result" => nil}))
    end)

    assert {:ok, false} = Redis.acquire_lease(conn, "key", "value", 1_000)
  end

  test "renews and releases leases with compare-and-act Lua scripts", %{
    bypass: bypass,
    conn: conn
  } do
    test_pid = self()

    Bypass.expect(bypass, "POST", "/", fn conn ->
      {:ok, body, conn} = Plug.Conn.read_body(conn)
      command = Jason.decode!(body)
      send(test_pid, {:command, command})

      result =
        case command do
          ["EVAL", _script, "1", "key", "machine-a", "1000"] -> 1
          ["EVAL", _script, "1", "key", "machine-a"] -> 1
        end

      Plug.Conn.resp(conn, 200, Jason.encode!(%{"result" => result}))
    end)

    assert {:ok, true} = Redis.renew_lease(conn, "key", "machine-a", 1_000)
    assert :ok = Redis.release_lease(conn, "key", "machine-a")

    assert_receive {:command, ["EVAL", renew_script, "1", "key", "machine-a", "1000"]}
    assert renew_script =~ "PEXPIRE"
    assert_receive {:command, ["EVAL", release_script, "1", "key", "machine-a"]}
    assert release_script =~ "DEL"
  end

  test "stores and reads JSON values", %{bypass: bypass, conn: conn} do
    Bypass.expect(bypass, "POST", "/", fn conn ->
      {:ok, body, conn} = Plug.Conn.read_body(conn)

      response =
        case Jason.decode!(body) do
          ["SET", "status", payload, "EX", "15"] ->
            assert Jason.decode!(payload) == %{"state" => "connected"}
            %{"result" => "OK"}

          ["GET", "status"] ->
            %{"result" => Jason.encode!(%{"state" => "connected"})}
        end

      Plug.Conn.resp(conn, 200, Jason.encode!(response))
    end)

    assert :ok = Redis.set_json(conn, "status", %{"state" => "connected"}, 15)
    assert {:ok, %{"state" => "connected"}} = Redis.get_json(conn, "status")
  end

  test "returns errors without raising", %{bypass: bypass, conn: conn} do
    Bypass.expect(bypass, "POST", "/", fn conn ->
      Plug.Conn.resp(conn, 500, "boom")
    end)

    assert {:error, {:http_status, 500, "boom"}} = Redis.command(conn, ["GET", "x"])
    assert :error = Redis.get_json(conn, "x")
  end
end
