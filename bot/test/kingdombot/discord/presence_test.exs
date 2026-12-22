defmodule Kingdombot.Discord.PresenceTest do
  use ExUnit.Case, async: true

  import ExUnit.CaptureLog

  alias Kingdombot.Discord.Presence

  test "default presence is Do Not Disturb watching You" do
    payload =
      Presence.default_presence_payload()
      |> IO.iodata_to_binary()
      |> :erlang.binary_to_term()

    assert payload == %{
             "op" => 3,
             "d" => %{
               "since" => nil,
               "activities" => [%{"name" => "You", "type" => 3}],
               "status" => "dnd",
               "afk" => false
             }
           }
  end

  test "set_default/0 is safe to call when no shard is connected" do
    log =
      capture_log(fn ->
        assert :ok = Presence.set_default()
      end)

    assert log =~ "skipping presence update"
  end
end
