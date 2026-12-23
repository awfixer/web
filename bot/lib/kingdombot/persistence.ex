defmodule Kingdombot.Persistence do
  @moduledoc """
  One atomic-write helper for the on-disk state files (`accounts.json`,
  `sticky_roles.json`): mkdir, write to a temp file, chmod 0o600, rename.

  Both callers duplicate-corrupt protection in their loaders: a file that
  fails to parse is moved to `<file>.corrupt` before empty state can be
  persisted over it (see Accounts.load_users / RoleKeeper.parse_assignments).
  """

  require Logger

  @spec write(atom() | binary(), iodata()) :: :ok | {:error, term()}
  def write(file, json) when is_binary(file) do
    result =
      with :ok <- File.mkdir_p(Path.dirname(file)),
           tmp = file <> ".tmp",
           :ok <- File.write(tmp, json),
           :ok <- File.chmod(tmp, 0o600),
           :ok <- File.rename(tmp, file) do
        :ok
      end

    case result do
      :ok -> :ok
      {:error, reason} -> {:error, reason}
    end
  end

  @doc """
  A loader that parsed an invalid file moves it aside so a following persist
  cannot overwrite the original (still-recoverable) data with empty state.
  Returns `:quarantined` when the file was renamed, or `:blocked` when the
  move failed — the loader should refuse to persist in that case.
  """
  @spec quarantine_corrupt(binary()) :: :quarantined | :blocked
  def quarantine_corrupt(file) when is_binary(file) do
    case File.rename(file, file <> ".corrupt") do
      :ok ->
        Logger.error("State file was invalid; moved to #{file}.corrupt")
        :quarantined

      {:error, reason} ->
        Logger.error(
          "State file was invalid and could not be moved aside (#{inspect(reason)}); refusing to persist over it"
        )

        :blocked
    end
  end
end
