defmodule Kingdombot.Application do
  # See https://hexdocs.pm/elixir/Application.html
  # for more information on OTP Applications
  @moduledoc false

  use Application

  @impl true
  def start(_type, _args) do
    # Boot-order contract for OpenTelemetry: `:opentelemetry` and
    # `:opentelemetry_exporter` are independent deps, so their relative start
    # order is unspecified. When `:opentelemetry` starts first, its batch
    # processor's one-time exporter init races `:inets` (the httpc transport)
    # — on Elixir 1.20 the exporter loses, logs `:inets_not_started`, and the
    # processor is left `undefined` with NO retry, dead for the process.
    # `:opentelemetry` is therefore `runtime: false` in mix.exs and started
    # here, after `:inets` is guaranteed.
    {:ok, _} = Application.ensure_all_started(:inets)
    {:ok, _} = Application.ensure_all_started(:opentelemetry)

    setup_opentelemetry()

    children =
      [
        {Phoenix.PubSub, name: Kingdombot.PubSub},
        Kingdombot.Telemetry.Exporter,
        Kingdombot.LogStore,
        Kingdombot.Discord.Triggers
      ] ++
        database_children() ++
        [
          Kingdombot.Discord.RoleKeeper,
          Kingdombot.Discord.QuarantineStore,
          Kingdombot.Discord.VerificationStore,
          Kingdombot.Accounts,
          Kingdombot.Accounts.PlaybackCache,
          {Finch, name: Kingdombot.Finch},
          Kingdombot.Status
        ] ++ discord_children() ++ [KingdombotWeb.Endpoint]

    # See https://hexdocs.pm/elixir/Supervisor.html
    # for other strategies and supported options
    opts = [strategy: :one_for_one, name: Kingdombot.Supervisor]
    result = Supervisor.start_link(children, opts)
    maybe_add_telemetry_logger()
    maybe_add_log_store_logger()
    result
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

  defp maybe_add_log_store_logger do
    if Kingdombot.LogStore.configured?() do
      case :logger.add_handler(:kingdombot_log_store, Kingdombot.LogStore.Handler, %{
             level: :info,
             config: %{}
           }) do
        :ok ->
          :ok

        {:error, {:already_exist, _handler}} ->
          :ok

        {:error, reason} ->
          require Logger
          Logger.warning("Could not attach raw log store handler: #{inspect(reason)}")
          :ok
      end
    end

    :ok
  end

  defp maybe_add_telemetry_logger do
    if Kingdombot.Telemetry.Exporter.configured?() do
      case :logger.add_handler(:kingdombot_betterstack, Kingdombot.Telemetry.LoggerHandler, %{
             level: :info,
             config: %{}
           }) do
        :ok ->
          :ok

        {:error, {:already_exist, _handler}} ->
          :ok

        {:error, reason} ->
          require Logger
          Logger.warning("Could not attach Better Stack logger handler: #{inspect(reason)}")
          :ok
      end
    end

    :ok
  end

  defp database_children do
    if Kingdombot.DB.configured?() do
      [{Kingdombot.DB, []}]
    else
      []
    end
  end

  defp discord_children do
    if Application.get_env(:kingdombot, :start_discord_bot, false) do
      [
        Kingdombot.Discord.Runtime,
        {DynamicSupervisor, name: Kingdombot.Discord.GatewaySupervisor, strategy: :one_for_one},
        Kingdombot.Discord.GatewayLeader
      ]
    else
      []
    end
  end
end
