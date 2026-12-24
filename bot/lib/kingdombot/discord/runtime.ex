defmodule Kingdombot.Discord.Runtime do
  @moduledoc """
  Starts the Nostrum REST runtime on every Fly Machine.

  Nostrum is configured with `num_shards: :manual`, so starting the application
  brings up the shared REST ratelimiter and caches without opening a gateway
  connection. `Kingdombot.Discord.Gateway` opens the single shard only on the
  machine holding the Redis leader lease, while all Machines can still make
  Discord REST calls for slash commands and moderation.
  """

  use GenServer

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, opts, name: Keyword.get(opts, :name, __MODULE__))
  end

  @impl true
  def init(_opts) do
    case Application.ensure_all_started(:nostrum) do
      {:ok, _apps} ->
        {:ok, %{}}

      {:error, reason} ->
        {:stop, {:nostrum_start_failed, reason}}
    end
  end
end
