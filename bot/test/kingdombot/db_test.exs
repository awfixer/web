defmodule Kingdombot.DBTest do
  use ExUnit.Case, async: true

  alias Kingdombot.DB

  test "parses a Neon connection string" do
    opts =
      DB.parse_url(
        "postgresql://owner:secret@ep-example-pooler.us-east-1.aws.neon.tech/kingdombot?channel_binding=require&sslmode=require"
      )

    assert opts[:hostname] == "ep-example-pooler.us-east-1.aws.neon.tech"
    assert opts[:username] == "owner"
    assert opts[:password] == "secret"
    assert opts[:database] == "kingdombot"
    assert opts[:port] == 5432
    assert opts[:ssl] == true
    assert opts[:channel_binding] == :require
    assert opts[:prepare] == :unnamed
  end

  test "honors sslmode=disable and channel_binding=disable" do
    opts =
      DB.parse_url("postgres://owner@localhost:5433/test?sslmode=disable&channel_binding=disable")

    assert opts[:ssl] == false
    assert opts[:channel_binding] == :disable
    assert opts[:port] == 5433
  end
end
