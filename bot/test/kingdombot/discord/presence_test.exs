defmodule Kingdombot.Discord.PresenceTest do
  use ExUnit.Case, async: false

  import ExUnit.CaptureLog

  alias Kingdombot.Discord.Presence

  defmodule FakeSession do
    @behaviour :gen_statem

    @impl true
    def callback_mode, do: [:state_functions, :state_enter]

    @impl true
    def init({state, test_pid}), do: {:ok, state, %{test_pid: test_pid}}

    def connected(:enter, _previous_state, data), do: {:keep_state, data}

    def connected(:cast, {:status_update, payload}, data) do
      send(data.test_pid, {:status_update, payload})
      {:keep_state, data}
    end

    def connecting_http(:enter, _previous_state, data), do: {:keep_state, data}
  end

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

  test "set_default/0 sends the presence payload to connected shard sessions only" do
    test_pid = self()
    start_shard_supervisor()

    connected = start_session(:connected, test_pid)
    connecting = start_session(:connecting_http, test_pid)

    assert :ok = Presence.set_default()

    assert_receive {:status_update, payload}
    assert payload |> IO.iodata_to_binary() |> :erlang.binary_to_term() == expected_payload()
    refute_receive {:status_update, _other_payload}
    assert Process.alive?(connected)
    assert Process.alive?(connecting)
  end

  defp expected_payload do
    %{
      "op" => 3,
      "d" => %{
        "since" => nil,
        "activities" => [%{"name" => "You", "type" => 3}],
        "status" => "dnd",
        "afk" => false
      }
    }
  end

  defp start_shard_supervisor do
    start_supervised!({DynamicSupervisor, name: Nostrum.Shard.Supervisor, strategy: :one_for_one})
  end

  defp start_session(state, test_pid) do
    shard_spec = %{
      id: :fake_shard,
      start:
        {Supervisor, :start_link,
         [
           [
             %{
               id: Nostrum.Shard.Session,
               start: {:gen_statem, :start_link, [FakeSession, {state, test_pid}, []]}
             }
           ],
           [strategy: :one_for_one]
         ]}
    }

    {:ok, shard_pid} = DynamicSupervisor.start_child(Nostrum.Shard.Supervisor, shard_spec)

    [{Nostrum.Shard.Session, session_pid, _type, _modules}] = Supervisor.which_children(shard_pid)
    session_pid
  end
end
