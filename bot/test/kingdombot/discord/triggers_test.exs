defmodule Kingdombot.Discord.TriggersTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Discord.Triggers

  @valid_json """
  {
    "hi": ["Hello!", "Hey!"],
    "good morning": ["Good morning!", "Morning!"],
    "c++": ["A fine language.", "Pointers!"]
  }
  """

  describe "parse/1" do
    test "compiles valid trigger JSON" do
      assert {:ok, triggers} = Triggers.parse(@valid_json)
      assert length(triggers) == 3
      assert Enum.map(triggers, & &1.phrase) |> Enum.sort() == ["c++", "good morning", "hi"]
    end

    test "normalizes whitespace in phrases and responses" do
      assert {:ok, [trigger]} = Triggers.parse(~s({"  good   morning  ": ["  Hello  "]}))
      assert trigger.phrase == "good morning"
      assert trigger.responses == ["Hello"]
    end

    test "returns errors for malformed or invalid trigger files" do
      assert {:error, {:invalid_json, _}} = Triggers.parse("not json")
      assert {:error, :expected_json_object} = Triggers.parse(~s(["hi"]))
      assert {:error, {:empty_phrase, "  "}} = Triggers.parse(~s({"  ": ["Hello"]}))
      assert {:error, {:empty_responses, "hi"}} = Triggers.parse(~s({"hi": []}))
      assert {:error, {:invalid_responses, "hi"}} = Triggers.parse(~s({"hi": "Hello"}))
      assert {:error, {:invalid_responses, "hi"}} = Triggers.parse(~s({"hi": [""]}))
      assert {:error, {:invalid_responses, "hi"}} = Triggers.parse(~s({"hi": [123]}))
    end

    test "rejects responses longer than Discord's message limit" do
      long = String.duplicate("a", 2001)

      assert {:error, {:response_too_long, "hi"}} =
               Triggers.parse(Jason.encode!(%{"hi" => [long]}))
    end
  end

  describe "matching_triggers/2" do
    setup do
      {:ok, triggers} = Triggers.parse(@valid_json)
      %{triggers: triggers}
    end

    test "matches case-insensitively", %{triggers: triggers} do
      assert [%{phrase: "hi"}] = Triggers.matching_triggers(triggers, "HI there")
      assert [%{phrase: "good morning"}] = Triggers.matching_triggers(triggers, "Good Morning!")
    end

    test "matches only whole words", %{triggers: triggers} do
      assert [] = Triggers.matching_triggers(triggers, "this is a test")
      assert [] = Triggers.matching_triggers(triggers, "inhale")
      assert [%{phrase: "hi"}] = Triggers.matching_triggers(triggers, "well, hi!")
    end

    test "allows flexible whitespace in phrases", %{triggers: triggers} do
      assert [%{phrase: "good morning"}] =
               Triggers.matching_triggers(triggers, "good\n  morning")
    end

    test "escapes regex metacharacters in phrases", %{triggers: triggers} do
      assert [%{phrase: "c++"}] = Triggers.matching_triggers(triggers, "I like c++ a lot")
      assert [] = Triggers.matching_triggers(triggers, "I like c")
    end

    test "can match multiple triggers in one message", %{triggers: triggers} do
      phrases =
        triggers
        |> Triggers.matching_triggers("good morning, hi there")
        |> Enum.map(& &1.phrase)
        |> Enum.sort()

      assert phrases == ["good morning", "hi"]
    end
  end

  describe "pick/2" do
    setup do
      {:ok, triggers} = Triggers.parse(@valid_json)
      %{triggers: triggers}
    end

    test "returns a response from the matched trigger", %{triggers: triggers} do
      assert {:ok, %{phrase: "hi", response: response}} = Triggers.pick(triggers, "hi!")
      assert response in ["Hello!", "Hey!"]
    end

    test "returns :none when nothing matches", %{triggers: triggers} do
      assert :none = Triggers.pick(triggers, "unrelated message")
      assert :none = Triggers.pick(triggers, nil)
    end
  end

  describe "loaded triggers" do
    test "loads the checked-in responses file" do
      assert Triggers.count() >= 4
      assert {:ok, %{phrase: "hello", response: response}} = Triggers.response_for("Hello there!")
      assert response in ["Hello there!", "Hey! Welcome to the kingdom.", "Hi! How can I help?"]
    end

    test "supports reloading from disk" do
      assert {:ok, count} = Triggers.reload()
      assert count == Triggers.count()
    end
  end
end
