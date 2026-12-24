defmodule Kingdombot.Discord.VerificationTest do
  use ExUnit.Case, async: true

  alias Kingdombot.Discord.{Verification, VerificationStore}
  alias Kingdombot.TestDiscordApi
  alias Nostrum.Struct.Guild.{Member, Role}
  alias Nostrum.Struct.User

  @guild_id 100
  @user_id 500
  @verified_role_id 901
  @exempt_role_id 902
  @admin_role_id 903
  @now ~U[2026-12-23 12:00:00Z]
  @later ~U[2026-12-24 12:01:00Z]

  setup do
    TestDiscordApi.reset()

    store = :"verification_store_#{System.unique_integer([:positive])}"

    spec =
      Supervisor.child_spec({VerificationStore, name: store, file: nil}, id: store)

    start_supervised!(spec)

    opts = [
      api: TestDiscordApi,
      store: store,
      guild_id: @guild_id,
      verified_role_id: @verified_role_id,
      verification_exempt_role_id: @exempt_role_id,
      owner_id: 999_999,
      grace_seconds: 86_400,
      now: @now
    ]

    %{store: store, opts: opts}
  end

  defp role(id, permissions \\ 0) do
    %Role{id: id, name: "role-#{id}", position: 1, permissions: permissions, managed: false}
  end

  defp configure_kick(roles, extra \\ []) do
    TestDiscordApi.configure(
      [
        get_member: {:ok, %Member{user_id: @user_id, roles: roles}},
        get_roles: {:ok, [role(@guild_id), role(@verified_role_id), role(@admin_role_id)]},
        get_user: {:ok, %User{id: @user_id, username: "member", bot: false}},
        send_dm: :ok,
        kick_member: :ok
      ] ++ extra
    )
  end

  test "a joining member without Verified is tracked as pending", %{store: store, opts: opts} do
    :ok = Verification.handle_member_add(@guild_id, @user_id, [@guild_id], opts)

    record = VerificationStore.get(@guild_id, @user_id, store)
    assert record.user_id == @user_id
    assert record.pending_since == @now
    assert record.verified_at == nil
    assert TestDiscordApi.calls() == []
  end

  test "getting the Verified role marks the member verified and stops the sweep",
       %{store: store, opts: opts} do
    Verification.handle_member_add(@guild_id, @user_id, [@guild_id], opts)
    Verification.handle_member_update(@guild_id, @user_id, [@guild_id, @verified_role_id], opts)

    assert VerificationStore.get(@guild_id, @user_id, store).verified_at == @now

    summary = Verification.sweep(@later, opts)
    assert summary.due == 0
    assert summary.kicked == 0
    assert TestDiscordApi.calls() == []
  end

  test "a previously verified member is not kicked when the role later lapses",
       %{store: store, opts: opts} do
    Verification.handle_member_add(@guild_id, @user_id, [], opts)
    Verification.handle_member_update(@guild_id, @user_id, [@verified_role_id], opts)
    # Subscription lapses: Discord removes Verified. No query should ever target them again.
    Verification.handle_member_update(@guild_id, @user_id, [@guild_id], opts)

    assert VerificationStore.get(@guild_id, @user_id, store).verified_at != nil
    assert Verification.sweep(@later, opts).due == 0
    assert TestDiscordApi.calls() == []
  end

  test "sweep kicks a pending member after the grace window and clears the row",
       %{store: store, opts: opts} do
    Verification.handle_member_add(@guild_id, @user_id, [@guild_id], opts)
    configure_kick([@guild_id])

    summary = Verification.sweep(@later, opts)
    assert summary == %{due: 1, kicked: 1, verified: 0, exempt: 0, skipped: 0, errors: 0}
    assert VerificationStore.get(@guild_id, @user_id, store) == nil

    assert [
             {:get_member, [@guild_id, @user_id]},
             {:get_roles, [@guild_id]},
             {:get_user, [@user_id]},
             {:send_dm, [@user_id, message]},
             {:kick_member, [@guild_id, @user_id, reason]}
           ] = TestDiscordApi.calls()

    assert message =~ "https://verify.acw.rest/?utm_source=discord&utm_medium=unverified_kick"
    assert message =~ "https://l.acw.rest/discord"
    assert reason =~ "Did not verify"
  end

  test "sweep does nothing while the member is inside the grace window", %{opts: opts} do
    Verification.handle_member_add(@guild_id, @user_id, [@guild_id], opts)
    configure_kick([@guild_id])

    summary = Verification.sweep(DateTime.add(@now, 3600, :second), opts)
    assert summary.due == 0
    assert TestDiscordApi.calls() == []
  end

  test "sweep marks a member who verified in the meantime instead of kicking",
       %{store: store, opts: opts} do
    Verification.handle_member_add(@guild_id, @user_id, [@guild_id], opts)
    configure_kick([@guild_id, @verified_role_id])

    summary = Verification.sweep(@later, opts)
    assert summary.verified == 1
    assert summary.kicked == 0
    assert VerificationStore.get(@guild_id, @user_id, store).verified_at != nil
    refute Enum.any?(TestDiscordApi.calls(), &(elem(&1, 0) == :kick_member))
  end

  test "sweep exempts owners, exempt-role holders, administrators, and bots",
       %{store: store, opts: opts} do
    # Exempt role (joining without it, then holding it at sweep time).
    Verification.handle_member_add(@guild_id, 501, [], opts)

    TestDiscordApi.configure(get_member: {:ok, %Member{user_id: 501, roles: [@exempt_role_id]}})

    summary = Verification.sweep(@later, Keyword.put(opts, :now, @later))
    assert summary.exempt == 1
    assert VerificationStore.get(@guild_id, 501, store).verified_at != nil

    # Administrator permission.
    Verification.handle_member_add(@guild_id, 502, [], opts)

    TestDiscordApi.reset()

    TestDiscordApi.configure(
      get_member: {:ok, %Member{user_id: 502, roles: [@admin_role_id]}},
      get_roles: {:ok, [role(@admin_role_id, 0x8)]}
    )

    summary = Verification.sweep(@later, Keyword.put(opts, :now, @later))
    assert summary.exempt == 1
    assert VerificationStore.get(@guild_id, 502, store).verified_at != nil

    # Bot account.
    Verification.handle_member_add(@guild_id, 503, [], opts)
    TestDiscordApi.reset()

    TestDiscordApi.configure(
      get_member: {:ok, %Member{user_id: 503, roles: []}},
      get_roles: {:ok, [role(@guild_id)]},
      get_user: {:ok, %User{id: 503, username: "bot", bot: true}}
    )

    summary = Verification.sweep(@later, Keyword.put(opts, :now, @later))
    assert summary.skipped == 1
    assert VerificationStore.get(@guild_id, 503, store) == nil
    refute Enum.any?(TestDiscordApi.calls(), &(elem(&1, 0) == :kick_member))
  end

  test "sweep retries instead of kicking when administrator permissions cannot be checked",
       %{store: store, opts: opts} do
    Verification.handle_member_add(@guild_id, @user_id, [@guild_id], opts)

    TestDiscordApi.configure(
      get_member: {:ok, %Member{user_id: @user_id, roles: [@guild_id]}},
      get_roles: {:error, :temporarily_unavailable}
    )

    summary = Verification.sweep(@later, opts)
    assert summary.errors == 1
    assert summary.kicked == 0
    assert VerificationStore.get(@guild_id, @user_id, store) != nil
    refute Enum.any?(TestDiscordApi.calls(), &(elem(&1, 0) == :kick_member))
  end

  test "sweep delivers a best-effort DM even when it fails, then still kicks", %{opts: opts} do
    Verification.handle_member_add(@guild_id, @user_id, [@guild_id], opts)

    configure_kick([@guild_id], send_dm: {:error, :cannot_send})

    assert Verification.sweep(@later, opts).kicked == 1
    assert Enum.any?(TestDiscordApi.calls(), &(elem(&1, 0) == :kick_member))
  end

  test "sweep is disabled without a configured Verified role", %{store: store, opts: opts} do
    Verification.handle_member_add(@guild_id, @user_id, [@guild_id], opts)
    TestDiscordApi.reset()

    disabled = Keyword.put(opts, :verified_role_id, nil)
    assert Verification.configured?(disabled) == false

    assert Verification.sweep(@later, disabled) ==
             %{due: 0, kicked: 0, verified: 0, exempt: 0, skipped: 0, errors: 0}

    assert TestDiscordApi.calls() == []
    assert VerificationStore.get(@guild_id, @user_id, store) != nil
  end

  test "backfill gives existing unverified members a grace period from now",
       %{store: store, opts: opts} do
    TestDiscordApi.configure(
      list_guild_members:
        {:ok,
         [
           %Member{user_id: 601, roles: [@guild_id]},
           %Member{user_id: 602, roles: [@guild_id, @verified_role_id]},
           %Member{user_id: 999_999, roles: [@guild_id]}
         ]}
    )

    assert :ok = Verification.backfill(@guild_id, opts)

    pending = VerificationStore.get(@guild_id, 601, store)
    assert pending.pending_since == @now
    assert pending.verified_at == nil
    assert VerificationStore.get(@guild_id, 602, store) == nil
    assert VerificationStore.get(@guild_id, 999_999, store) == nil

    # A second READY does not reset the existing pending clock.
    TestDiscordApi.configure(
      list_guild_members: {:ok, [%Member{user_id: 601, roles: [@guild_id]}]}
    )

    later_ready = Keyword.put(opts, :now, @later)
    assert :ok = Verification.backfill(@guild_id, later_ready)
    assert VerificationStore.get(@guild_id, 601, store).pending_since == @now
  end
end
