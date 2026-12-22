defmodule Kingdombot.Discord.Triggers do
  @moduledoc """
  Loads auto-response triggers from `priv/discord/responses.json` and matches
  incoming Discord messages against them.

  The JSON file is an object mapping a trigger word or phrase to a non-empty
  list of response strings:

      {
        "hello": ["Hello there!", "Hey!"],
        "good morning": ["Good morning!"]
      }

  Matching is case-insensitive, phrase whitespace is flexible, and triggers only
  match on whole-word boundaries (so "hi" does not match "this").
  """

  use GenServer

  require Logger

  @persistent_key {__MODULE__, :triggers}
  @max_response_length 2000

  @type trigger :: %{phrase: String.t(), responses: [String.t()], regex: Regex.t()}

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, opts, name: __MODULE__)
  end

  @doc """
  Returns a random matching trigger and response for `content`, or `:none`.
  """
  @spec response_for(String.t() | nil) ::
          {:ok, %{phrase: String.t(), response: String.t()}} | :none
  def response_for(content) when is_binary(content) do
    @persistent_key
    |> :persistent_term.get([])
    |> pick(content)
  end

  def response_for(_content), do: :none

  @doc """
  Returns the number of loaded trigger phrases.
  """
  @spec count() :: non_neg_integer()
  def count do
    @persistent_key
    |> :persistent_term.get([])
    |> length()
  end

  @doc """
  Reloads the trigger file from disk. Useful in development; a release restart
  or redeploy is still the normal way to update production triggers.
  """
  @spec reload() :: {:ok, non_neg_integer()} | {:error, term()}
  def reload, do: GenServer.call(__MODULE__, :reload)

  @doc """
  Returns the default path to the trigger JSON file.
  """
  @spec default_path() :: String.t()
  def default_path do
    Application.app_dir(:kingdombot, "priv/discord/responses.json")
  end

  @doc """
  Parses and compiles trigger JSON. Returns an error for malformed JSON,
  non-object documents, empty phrases, empty response lists, invalid response
  values, or responses over Discord's 2000 character message limit.
  """
  @spec parse(String.t()) :: {:ok, [trigger()]} | {:error, term()}
  def parse(json) when is_binary(json) do
    case Jason.decode(json) do
      {:ok, map} when is_map(map) ->
        build_triggers(Map.to_list(map))

      {:ok, _other} ->
        {:error, :expected_json_object}

      {:error, %Jason.DecodeError{} = error} ->
        {:error, {:invalid_json, Exception.message(error)}}
    end
  end

  @doc """
  Returns all triggers in `triggers` whose phrase occurs in `content`.
  """
  @spec matching_triggers([trigger()], String.t()) :: [trigger()]
  def matching_triggers(triggers, content) when is_list(triggers) and is_binary(content) do
    Enum.filter(triggers, &Regex.match?(&1.regex, content))
  end

  @doc """
  Picks a random matching trigger and one of its responses.
  """
  @spec pick([trigger()], String.t() | nil) ::
          {:ok, %{phrase: String.t(), response: String.t()}} | :none
  def pick(triggers, content) when is_list(triggers) and is_binary(content) do
    case matching_triggers(triggers, content) do
      [] ->
        :none

      matches ->
        trigger = Enum.random(matches)
        {:ok, %{phrase: trigger.phrase, response: Enum.random(trigger.responses)}}
    end
  end

  def pick(_triggers, _content), do: :none

  @impl true
  def init(_opts) do
    path = Application.get_env(:kingdombot, :responses_file) || default_path()

    case load_file(path) do
      {:ok, triggers} ->
        :persistent_term.put(@persistent_key, triggers)
        {:ok, %{path: path, load_error: nil}}

      {:error, reason} ->
        Logger.error("Failed to load auto-response triggers from #{path}: #{inspect(reason)}")
        :persistent_term.put(@persistent_key, [])
        {:ok, %{path: path, load_error: reason}}
    end
  end

  @impl true
  def handle_call(:reload, _from, state) do
    case load_file(state.path) do
      {:ok, triggers} ->
        :persistent_term.put(@persistent_key, triggers)
        {:reply, {:ok, length(triggers)}, %{state | load_error: nil}}

      {:error, reason} ->
        Logger.error(
          "Failed to reload auto-response triggers from #{state.path}: #{inspect(reason)}"
        )

        {:reply, {:error, reason}, %{state | load_error: reason}}
    end
  end

  defp load_file(path) do
    with {:ok, json} <- File.read(path),
         {:ok, triggers} <- parse(json) do
      {:ok, triggers}
    end
  end

  defp build_triggers(pairs) do
    pairs
    |> Enum.reduce_while({:ok, []}, fn {phrase, responses}, {:ok, acc} ->
      case build_trigger(phrase, responses) do
        {:ok, trigger} -> {:cont, {:ok, [trigger | acc]}}
        {:error, reason} -> {:halt, {:error, reason}}
      end
    end)
    |> case do
      {:ok, triggers} -> {:ok, Enum.reverse(triggers)}
      {:error, _reason} = error -> error
    end
  end

  defp build_trigger(phrase, responses) when is_binary(phrase) and is_list(responses) do
    normalized_phrase = normalize_phrase(phrase)

    cond do
      normalized_phrase == "" ->
        {:error, {:empty_phrase, phrase}}

      responses == [] ->
        {:error, {:empty_responses, normalized_phrase}}

      not Enum.all?(responses, &(is_binary(&1) and String.trim(&1) != "")) ->
        {:error, {:invalid_responses, normalized_phrase}}

      true ->
        trimmed_responses = Enum.map(responses, &String.trim/1)

        if Enum.all?(trimmed_responses, &(String.length(&1) <= @max_response_length)) do
          {:ok,
           %{
             phrase: normalized_phrase,
             responses: trimmed_responses,
             regex: compile_regex(normalized_phrase)
           }}
        else
          {:error, {:response_too_long, normalized_phrase}}
        end
    end
  end

  defp build_trigger(phrase, _responses), do: {:error, {:invalid_responses, phrase}}

  defp normalize_phrase(phrase) do
    phrase
    |> String.trim()
    |> String.replace(~r/\s+/u, " ")
  end

  defp compile_regex(phrase) do
    pattern =
      phrase
      |> String.split(~r/\s+/u)
      |> Enum.map_join("\\s+", &Regex.escape/1)

    Regex.compile!("(?<![\\p{L}\\p{N}_])#{pattern}(?![\\p{L}\\p{N}_])", "iu")
  end
end
