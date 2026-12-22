defmodule Kingdombot.Discord.InteractionsTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Discord.Interactions

  describe "HTTP payloads" do
    test "responds to PING with PONG" do
      assert Interactions.handle(%{"type" => 1}) == %{type: 1}
    end

    test "handles /ping" do
      payload = %{"type" => 2, "data" => %{"name" => "ping"}}

      assert Interactions.handle(payload) == %{
               type: 4,
               data: %{content: "`[pong]` online."}
             }
    end

    test "handles /status as an ephemeral message" do
      payload = %{"type" => 2, "data" => %{"name" => "status"}}

      assert %{type: 4, data: %{content: content, flags: 64}} = Interactions.handle(payload)
      assert content =~ "Kingdombot is online."
      assert content =~ "`[gateway]`"
      assert content =~ "`[uptime]`"
    end

    test "handles unknown commands" do
      payload = %{"type" => 2, "data" => %{"name" => "does-not-exist"}}

      assert Interactions.handle(payload) == %{
               type: 4,
               data: %{content: "Unknown command.", flags: 64}
             }
    end

    test "acknowledges message components as not implemented" do
      payload = %{"type" => 3, "data" => %{"custom_id" => "example"}}

      assert %{type: 4, data: %{content: "This interaction is not implemented yet.", flags: 64}} =
               Interactions.handle(payload)
    end

    test "handles unsupported structures safely" do
      assert %{type: 4, data: %{flags: 64}} = Interactions.handle(%{"type" => 99})
      assert %{type: 4, data: %{flags: 64}} = Interactions.handle("not a map")
    end
  end

  describe "gateway structs" do
    test "responds to PING" do
      assert Interactions.handle(%Nostrum.Struct.Interaction{type: 1}) == %{type: 1}
    end

    test "handles application commands" do
      interaction = %Nostrum.Struct.Interaction{
        type: 2,
        data: %Nostrum.Struct.ApplicationCommandInteractionData{name: "ping"}
      }

      assert Interactions.handle(interaction) == %{type: 4, data: %{content: "`[pong]` online."}}
    end

    test "handles a command without data" do
      interaction = %Nostrum.Struct.Interaction{type: 2, data: nil}

      assert %{type: 4, data: %{content: "Unknown command.", flags: 64}} =
               Interactions.handle(interaction)
    end
  end
end
