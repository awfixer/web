defmodule Kingdombot.Accounts.Provider do
  @moduledoc """
  Behaviour implemented by linkable account providers (OAuth providers that
  store credentials in `Kingdombot.Accounts`).
  """

  @callback configured?() :: boolean()
  @callback authorize_url(state :: String.t()) :: {:ok, String.t()} | {:error, :not_configured}
  @callback connect(code :: String.t()) :: {:ok, map()} | {:error, term()}
end
