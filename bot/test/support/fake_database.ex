defmodule Kingdombot.FakeDatabase do
  @moduledoc false

  # ETS-backed fake for `Kingdombot.DB.query/3` covering the exact statements
  # used by Accounts and RoleKeeper's Postgres stores.

  def new_table do
    table = :"fake_db_#{System.unique_integer([:positive])}"
    :ets.new(table, [:named_table, :public, :set])
    table
  end

  def query(sql, params, opts) do
    table = Keyword.fetch!(opts, :server)

    cond do
      String.contains?(sql, "INSERT INTO bot_accounts") ->
        [user_id, provider, link] = params
        :ets.insert(table, {{:account, user_id, provider}, link})
        ok_result(nil, 1)

      String.contains?(sql, "SELECT provider, link FROM bot_accounts") ->
        [user_id] = params

        rows =
          :ets.match_object(table, {{:account, user_id, :_}, :_})
          |> Enum.sort_by(fn {{:account, _user, provider}, _link} -> provider end)
          |> Enum.map(fn {{:account, _user, provider}, link} -> [provider, link] end)

        ok_result(rows)

      String.contains?(sql, "SELECT link FROM bot_accounts") ->
        [user_id, provider] = params

        rows =
          :ets.lookup(table, {:account, user_id, provider})
          |> Enum.map(fn {_, link} -> [link] end)

        ok_result(rows)

      String.contains?(sql, "UPDATE bot_accounts") ->
        [user_id, provider, updates] = params
        key = {:account, user_id, provider}

        rows =
          case :ets.lookup(table, key) do
            [{^key, existing}] ->
              :ets.insert(table, {key, Map.merge(existing, updates)})
              [[user_id]]

            [] ->
              []
          end

        ok_result(rows, length(rows))

      String.contains?(sql, "DELETE FROM bot_accounts") ->
        [user_id, provider] = params
        :ets.delete(table, {:account, user_id, provider})
        ok_result(nil, 1)

      String.contains?(sql, "SELECT count(*) FROM bot_accounts") ->
        count = :ets.select_count(table, [{{{:account, :_, :_}, :_}, [], [true]}])
        ok_result([[count]])

      String.contains?(sql, "INSERT INTO bot_sticky_roles") ->
        [guild_id, role_id, user_id] = params
        :ets.insert(table, {{:role, guild_id, role_id, user_id}})
        ok_result(nil, 1)

      String.contains?(
        sql,
        "DELETE FROM bot_sticky_roles WHERE guild_id = $1 AND role_id = $2 AND user_id = $3"
      ) ->
        [guild_id, role_id, user_id] = params
        :ets.delete(table, {:role, guild_id, role_id, user_id})
        ok_result(nil, 1)

      String.contains?(sql, "DELETE FROM bot_sticky_roles WHERE guild_id = $1 AND role_id = $2") ->
        [guild_id, role_id] = params

        :ets.match_delete(table, {{:role, guild_id, role_id, :_}})
        ok_result(nil, 1)

      String.contains?(sql, "SELECT role_id FROM bot_sticky_roles") ->
        [guild_id, user_id, current_role_ids] = params

        rows =
          :ets.match_object(table, {{:role, guild_id, :_, user_id}})
          |> Enum.map(fn {{:role, _guild, role_id, _user}} -> role_id end)
          |> Enum.reject(&(&1 in current_role_ids))
          |> Enum.sort()
          |> Enum.map(&[&1])

        ok_result(rows)

      String.contains?(sql, "SELECT guild_id, role_id, user_id FROM bot_sticky_roles") ->
        rows =
          :ets.match_object(table, {{:role, :_, :_, :_}})
          |> Enum.map(fn {{:role, guild_id, role_id, user_id}} ->
            [guild_id, role_id, user_id]
          end)
          |> Enum.sort()

        ok_result(rows)

      String.contains?(sql, "SELECT count(*) FROM bot_sticky_roles") ->
        count = :ets.select_count(table, [{{{:role, :_, :_, :_}}, [], [true]}])
        ok_result([[count]])

      String.contains?(sql, "INSERT INTO bot_quarantines") ->
        [guild_id, user_id, previous_roles, quarantine_role_id, reason, quarantined_at] = params
        record = {guild_id, user_id, previous_roles, quarantine_role_id, reason, quarantined_at}
        :ets.insert(table, {{:quarantine, guild_id, user_id}, record})
        ok_result(nil, 1)

      String.contains?(sql, "SELECT") and
        String.contains?(sql, "FROM bot_quarantines") and
          String.contains?(sql, "WHERE guild_id = $1 AND user_id = $2") ->
        [guild_id, user_id] = params

        rows =
          :ets.lookup(table, {:quarantine, guild_id, user_id})
          |> Enum.map(fn {{:quarantine, _g, _u}, record} -> Tuple.to_list(record) end)

        ok_result(rows)

      String.contains?(sql, "SELECT") and
        String.contains?(sql, "FROM bot_quarantines") and
          String.contains?(sql, "WHERE guild_id = $1") ->
        [guild_id] = params

        rows =
          :ets.match_object(table, {{:quarantine, guild_id, :_}, :_})
          |> Enum.map(fn {{:quarantine, _g, _u}, record} -> Tuple.to_list(record) end)
          |> Enum.sort_by(fn [_g, user_id | _rest] -> user_id end)

        ok_result(rows)

      String.contains?(sql, "SELECT") and
        String.contains?(sql, "FROM bot_quarantines") and
          String.contains?(sql, "ORDER BY guild_id, user_id") ->
        rows =
          :ets.match_object(table, {{:quarantine, :_, :_}, :_})
          |> Enum.map(fn {{:quarantine, _g, _u}, record} -> Tuple.to_list(record) end)
          |> Enum.sort_by(fn [guild_id, user_id | _rest] -> {guild_id, user_id} end)

        ok_result(rows)

      String.contains?(sql, "DELETE FROM bot_quarantines WHERE guild_id = $1 AND user_id = $2") ->
        [guild_id, user_id] = params
        :ets.delete(table, {:quarantine, guild_id, user_id})
        ok_result(nil, 1)

      String.contains?(sql, "SELECT count(*) FROM bot_quarantines") ->
        count = :ets.select_count(table, [{{{:quarantine, :_, :_}, :_}, [], [true]}])
        ok_result([[count]])

      true ->
        raise "Unhandled fake database query: #{sql} params=#{inspect(params)}"
    end
  end

  defp ok_result(rows, num_rows \\ nil) do
    {:ok, %Postgrex.Result{rows: rows, num_rows: num_rows || length(rows || [])}}
  end
end
