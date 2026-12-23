defmodule Kingdombot.MixProject do
  use Mix.Project

  def project do
    [
      app: :kingdombot,
      version: "0.1.0",
      elixir: "~> 1.18",
      elixirc_paths: elixirc_paths(Mix.env()),
      start_permanent: Mix.env() == :prod,
      aliases: aliases(),
      deps: deps(),
      compilers: [:phoenix_live_view] ++ Mix.compilers(),
      listeners: [Phoenix.CodeReloader]
    ]
  end

  # Configuration for the OTP application.
  #
  # Type `mix help compile.app` for more information.
  def application do
    [
      mod: {Kingdombot.Application, []},
      extra_applications: [:logger, :runtime_tools, :crypto],
      # Included in releases but started explicitly by Kingdombot.Application
      # only when a Discord token is configured.
      included_applications: [:nostrum]
    ]
  end

  def cli do
    [
      preferred_envs: [precommit: :test]
    ]
  end

  # Specifies which paths to compile per environment.
  defp elixirc_paths(:test), do: ["lib", "test/support"]
  defp elixirc_paths(_), do: ["lib"]

  # Specifies your project dependencies.
  #
  # Type `mix help deps` for examples and options.
  defp deps do
    [
      {:phoenix, "~> 1.8.19"},
      {:phoenix_html, "~> 4.1"},
      {:phoenix_live_view, "~> 1.2.0"},
      {:jason, "~> 1.2"},
      {:bandit, "~> 1.5"},
      # Sentry error-reporting SDK (pointed at Better Stack's Sentry-compatible DSN).
      {:sentry, "~> 14.2"},
      # HTTP client used by Sentry's default transport.
      {:finch, "~> 0.21"},
      # OpenTelemetry tracing dependencies (traces export to Better Stack OTLP).
      {:opentelemetry, "~> 1.7", runtime: false},
      {:opentelemetry_api, "~> 1.5"},
      {:opentelemetry_exporter, "~> 1.10"},
      {:opentelemetry_semantic_conventions, "~> 1.27"},
      {:opentelemetry_bandit, "~> 0.3"},
      {:opentelemetry_phoenix, "~> 2.0"},
      {:opentelemetry_logger_metadata, "~> 0.2"},
      # Nostrum is vendored in vendor/nostrum (MIT, based on 0.10.4) so we can
      # extend the Discord client in-tree. It is started explicitly in
      # Kingdombot.Application only when a Discord token is configured, so the
      # Phoenix app and tests can run without Discord credentials.
      {:nostrum, path: "vendor/nostrum", runtime: false},
      # Shared state (linked accounts + sticky roles) lives in Neon Postgres.
      {:postgrex, "~> 0.23"},
      {:bypass, "~> 2.1", only: :test}
    ]
  end

  # Aliases are shortcuts or tasks specific to the current project.
  #
  # See the documentation for `Mix` for more info on aliases.
  defp aliases do
    [
      setup: ["deps.get"],
      precommit: [
        "compile --warnings-as-errors",
        "deps.unlock --unused",
        "format --check-formatted",
        "test"
      ]
    ]
  end
end
