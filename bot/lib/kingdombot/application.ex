defmodule Kingdombot.Application do
  # See https://elixir.hexdocs.pm/Application.html
  # for more information on OTP Applications
  @moduledoc false

  use Application

  @impl true
  def start(_type, _args) do
    setup_opentelemetry()
    maybe_start_nostrum()

    children =
      [
        KingdombotWeb.Telemetry,
        {Phoenix.PubSub, name: Kingdombot.PubSub},
        Kingdombot.Discord.Triggers,
        Kingdombot.Discord.RoleKeeper,
        Kingdombot.Accounts,
        Kingdombot.Accounts.PlaybackCache,
        {Finch, name: Kingdombot.Finch},
        Kingdombot.Status
      ] ++ discord_children() ++ [KingdombotWeb.Endpoint]

    # See https://elixir.hexdocs.pm/Supervisor.html
    # for other strategies and supported options
    opts = [strategy: :one_for_one, name: Kingdombot.Supervisor]
    Supervisor.start_link(children, opts)
  end

  # Tell Phoenix to update the endpoint configuration
  # whenever the application is updated.
  @impl true
  def config_change(changed, _new, removed) do
    KingdombotWeb.Endpoint.config_change(changed, removed)
    :ok
  end

  defp setup_opentelemetry do
    OpentelemetryLoggerMetadata.setup()
    OpentelemetryBandit.setup()
    OpentelemetryPhoenix.setup(adapter: :bandit)
  end

  defp maybe_start_nostrum do
    if Application.get_env(:kingdombot, :start_discord_bot, false) do
      case Application.ensure_all_started(:nostrum) do
        {:ok, _apps} ->
          :ok

        {:error, reason} ->
          raise "Could not start Nostrum: #{inspect(reason)}"
      end
    end

    :ok
  end

  defp discord_children do
    if Application.get_env(:kingdombot, :start_discord_bot, false) do
      [Kingdombot.Discord.Consumer]
    else
      []
    end
  end
end
