defmodule Kingdombot.AccountsTest do
  use ExUnit.Case, async: true

  import Bitwise

  alias Kingdombot.{Accounts, FakeDatabase}

  defp start_accounts(opts \\ []) do
    name = :"accounts_#{System.unique_integer([:positive])}"
    spec = Supervisor.child_spec({Accounts, Keyword.put(opts, :name, name)}, id: name)
    start_supervised!(spec)
    name
  end

  defp spotify_link(overrides \\ %{}) do
    Map.merge(
      %{
        account_id: "spotify-user",
        display_name: "Listener",
        access_token: "access-secret",
        refresh_token: "refresh-secret",
        expires_at: 2_000_000_000,
        scopes: "user-read-currently-playing",
        linked_at: "2026-12-22T00:00:00Z"
      },
      overrides
    )
  end

  describe "in-memory links" do
    test "stores links per user and strips tokens from public links" do
      accounts = start_accounts()

      assert :ok = Accounts.put_link(42, :spotify, spotify_link(), accounts)

      assert :ok =
               Accounts.put_link(
                 "42",
                 :github,
                 %{login: "octocat", name: "Octo", access_token: "gh-secret"},
                 accounts
               )

      assert :ok =
               Accounts.put_link(43, :spotify, spotify_link(%{display_name: "Other"}), accounts)

      assert Accounts.get_links(42, accounts) == %{
               spotify: %{
                 account_id: "spotify-user",
                 display_name: "Listener",
                 expires_at: 2_000_000_000,
                 scopes: "user-read-currently-playing",
                 linked_at: "2026-12-22T00:00:00Z"
               },
               github: %{
                 login: "octocat",
                 name: "Octo"
               }
             }

      assert {:ok, link} = Accounts.get_link("42", :spotify, accounts)
      assert link.access_token == "access-secret"
      assert link.refresh_token == "refresh-secret"

      assert Accounts.get_links(43, accounts) |> Map.keys() == [:spotify]
      assert Accounts.get_links(43, accounts)[:spotify][:display_name] == "Other"
      assert Accounts.get_links(999, accounts) == %{}
      assert Accounts.get_links(nil, accounts) == %{}
      assert Accounts.get_link(999, :spotify, accounts) == :error
      assert Accounts.count(accounts) == 3
    end

    test "updates existing links and reports missing links" do
      accounts = start_accounts()
      :ok = Accounts.put_link(42, :spotify, spotify_link(), accounts)

      assert :ok =
               Accounts.update_link(
                 42,
                 :spotify,
                 %{access_token: "new-access", expires_at: 3_000_000_000},
                 accounts
               )

      assert {:ok, link} = Accounts.get_link(42, :spotify, accounts)
      assert link.access_token == "new-access"
      assert link.refresh_token == "refresh-secret"
      assert link.expires_at == 3_000_000_000

      assert {:error, :not_found} =
               Accounts.update_link(42, :github, %{access_token: "x"}, accounts)

      assert {:error, :not_found} =
               Accounts.update_link(999, :spotify, %{access_token: "x"}, accounts)
    end

    test "deletes links and removes empty users" do
      accounts = start_accounts()
      :ok = Accounts.put_link(42, :spotify, spotify_link(), accounts)
      :ok = Accounts.put_link(42, :github, %{login: "octocat"}, accounts)

      assert :ok = Accounts.delete_link(42, :spotify, accounts)
      assert :ok = Accounts.delete_link(42, :spotify, accounts)
      assert Accounts.get_links(42, accounts) == %{github: %{login: "octocat"}}
      assert Accounts.count(accounts) == 1

      assert :ok = Accounts.delete_link(42, :github, accounts)
      assert Accounts.get_links(42, accounts) == %{}
      assert Accounts.count(accounts) == 0
      assert :ok = Accounts.delete_link(nil, :spotify, accounts)
    end
  end

  describe "postgres store" do
    test "shares links across GenServer instances and encrypts tokens in rows" do
      table = FakeDatabase.new_table()

      opts = [store: :postgres, db: FakeDatabase, db_server: table]
      accounts = start_accounts(opts)
      other_machine = start_accounts(opts)

      assert :ok = Accounts.put_link(42, :spotify, spotify_link(), accounts)

      assert {:ok, link} = Accounts.get_link(42, :spotify, other_machine)
      assert link.access_token == "access-secret"
      assert link.refresh_token == "refresh-secret"

      assert Accounts.get_links(42, other_machine)[:spotify][:display_name] == "Listener"
      assert Accounts.count(other_machine) == 1

      stored = :ets.lookup(table, {:account, "42", "spotify"}) |> hd() |> elem(1)
      refute inspect(stored) =~ "access-secret"
      refute inspect(stored) =~ "refresh-secret"
      assert inspect(stored) =~ "enc:v1:"

      assert :ok = Accounts.update_link(42, :spotify, %{display_name: "Updated"}, other_machine)

      assert {:ok, %{display_name: "Updated", access_token: "access-secret"}} =
               Accounts.get_link(42, :spotify, accounts)

      assert {:error, :not_found} =
               Accounts.update_link(42, :github, %{login: "octocat"}, accounts)

      assert :ok = Accounts.delete_link(42, :spotify, accounts)
      assert Accounts.get_links(42, other_machine) == %{}
      assert Accounts.count(accounts) == 0
    end
  end

  describe "postgres store with Redis cache" do
    test "caches links in Redis and bypasses cache with fresh: true" do
      table = FakeDatabase.new_table()
      redis = start_supervised!({Kingdombot.TestRedis, []})

      opts = [
        store: :postgres,
        db: FakeDatabase,
        db_server: table,
        redis: redis,
        redis_module: Kingdombot.TestRedis
      ]

      accounts = start_accounts(opts)
      :ok = Accounts.put_link(42, :spotify, spotify_link(), accounts)

      key = "kingdombot:accounts:42:spotify"
      assert Kingdombot.TestRedis.data(redis, key) == nil

      assert {:ok, %{display_name: "Listener"}} = Accounts.get_link(42, :spotify, accounts)
      assert is_map(Kingdombot.TestRedis.data(redis, key))

      # Simulate a stale cached row written by another Machine while the
      # database already has the newer link.
      [{{:account, "42", "spotify"}, raw}] = :ets.lookup(table, {:account, "42", "spotify"})

      updated_raw = Map.put(raw, "display_name", "Updated")

      :ets.insert(table, {{:account, "42", "spotify"}, updated_raw})

      assert {:ok, %{display_name: "Listener"}} = Accounts.get_link(42, :spotify, accounts)

      assert {:ok, %{display_name: "Updated"}} =
               Accounts.get_link(42, :spotify, accounts, fresh: true)

      assert :ok = Accounts.update_link(42, :spotify, %{display_name: "Newest"}, accounts)
      assert Kingdombot.TestRedis.data(redis, key) == nil
      assert {:ok, %{display_name: "Newest"}} = Accounts.get_link(42, :spotify, accounts)

      assert :ok = Accounts.delete_link(42, :spotify, accounts)
      assert Kingdombot.TestRedis.data(redis, key) == nil
    end
  end

  describe "file persistence" do
    test "persists links atomically with encrypted tokens and reloads them" do
      file =
        Path.join(
          System.tmp_dir!(),
          "kingdombot_accounts_#{System.unique_integer([:positive])}.json"
        )

      on_exit(fn ->
        File.rm(file)
        File.rm(file <> ".tmp")
      end)

      accounts = start_accounts(file: file)
      :ok = Accounts.put_link(42, :spotify, spotify_link(), accounts)

      contents = File.read!(file)
      refute contents =~ "access-secret"
      refute contents =~ "refresh-secret"
      assert contents =~ "enc:v1:"
      assert contents =~ ~s("spotify-user")

      assert {:ok, %File.Stat{mode: mode}} = File.stat(file)
      assert (mode &&& 0o777) == 0o600

      reloaded = start_accounts(file: file)

      assert {:ok, link} = Accounts.get_link(42, :spotify, reloaded)
      assert link.access_token == "access-secret"
      assert link.refresh_token == "refresh-secret"
      assert link.display_name == "Listener"
      assert link.expires_at == 2_000_000_000

      assert Accounts.get_links(42, reloaded)[:spotify][:display_name] == "Listener"
      :ok = Accounts.delete_link(42, :spotify, reloaded)
      assert Accounts.get_links(42, start_accounts(file: file)) == %{}
    end

    test "ignores invalid files and unreadable provider entries without crashing" do
      file =
        Path.join(
          System.tmp_dir!(),
          "kingdombot_accounts_invalid_#{System.unique_integer([:positive])}.json"
        )

      on_exit(fn -> File.rm(file) end)

      File.write!(file, "not json")
      assert Accounts.count(start_accounts(file: file)) == 0

      File.write!(
        file,
        Jason.encode!(%{
          "users" => %{
            "42" => %{
              "spotify" => %{"display_name" => "Broken", "access_token" => "enc:v1:invalid"},
              "github" => %{"login" => "octocat", "access_token" => nil, "unknown" => "ignored"},
              "youtube" => %{"display_name" => "Ignored"}
            }
          }
        })
      )

      accounts = start_accounts(file: file)

      assert Accounts.get_link(42, :spotify, accounts) == :error
      assert {:ok, %{login: "octocat"}} = Accounts.get_link(42, :github, accounts)
      assert Accounts.get_links(42, accounts) == %{github: %{login: "octocat"}}
    end

    test "keeps working in memory when the file cannot be written" do
      # Make the parent path a regular file so mkdir_p fails.
      file_path = Path.join(System.tmp_dir!(), "blocked_#{System.unique_integer([:positive])}")
      File.write!(file_path, "blocked")
      on_exit(fn -> File.rm(file_path) end)

      accounts = start_accounts(file: Path.join(file_path, "accounts.json"))
      :ok = Accounts.put_link(42, :spotify, spotify_link(), accounts)
      assert {:ok, _link} = Accounts.get_link(42, :spotify, accounts)
    end
  end
end
