defmodule Kingdombot.Discord.Ids do
  @moduledoc """
  Helpers for parsing Discord snowflake IDs from JSON payloads and env vars.
  """

  @spec parse(term()) :: {:ok, integer()} | :error
  def parse(value) when is_integer(value) and value > 0, do: {:ok, value}

  def parse(value) when is_binary(value) do
    case Integer.parse(String.trim(value)) do
      {integer, ""} when integer > 0 -> {:ok, integer}
      _ -> :error
    end
  end

  def parse(_value), do: :error

  @spec parse!(term()) :: integer()
  def parse!(value) do
    case parse(value) do
      {:ok, integer} -> integer
      :error -> raise ArgumentError, "invalid Discord ID: #{inspect(value)}"
    end
  end

  @spec parse_list(term()) :: [integer()]
  def parse_list(values) when is_list(values) do
    Enum.flat_map(values, fn value ->
      case parse(value) do
        {:ok, integer} -> [integer]
        :error -> []
      end
    end)
  end

  def parse_list(_value), do: []
end
