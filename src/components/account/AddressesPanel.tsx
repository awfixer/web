import { For, Show, createSignal } from "solid-js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";

import {
  createAccountAddress,
  deleteAccountAddress,
  updateAccountAddress,
} from "../../lib/account-actions";
import type {
  AccountAddress,
  AccountAddressInput,
} from "../../lib/account-types";
import { COUNTRIES } from "../../lib/countries";
import { accountAddressesQuery } from "../../lib/queries";
import AccountPanel from "./AccountPanel";

type Editing =
  | { mode: "create" }
  | { mode: "edit"; address: AccountAddress };

function fullName(address: AccountAddress): string | null {
  const name = [address.firstName, address.lastName]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(" ");
  return name || null;
}

function cityLine(address: AccountAddress): string | null {
  const locality = [address.city, address.province]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(", ");
  const line = [locality, address.postalCode]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(" ");
  return line || null;
}

function errorText(error: unknown): string | null {
  if (!error) return null;
  return error instanceof Error ? error.message : String(error);
}

function AddressForm(props: {
  editing: Editing;
  isFirst: boolean;
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const initial = () =>
    props.editing.mode === "edit" ? props.editing.address : null;
  const [formError, setFormError] = createSignal<string | null>(null);

  const save = useMutation(() => ({
    mutationFn: (input: AccountAddressInput) =>
      props.editing.mode === "edit"
        ? updateAccountAddress(props.editing.address.id, input)
        : createAccountAddress(input),
    onSuccess: (view) => {
      queryClient.setQueryData(accountAddressesQuery().queryKey, view);
      props.onSaved(
        props.editing.mode === "edit"
          ? "Address updated."
          : "Address saved.",
      );
    },
    onError: (error) => {
      setFormError(errorText(error) ?? "Could not save the address.");
    },
  }));

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (save.isPending) return;
    setFormError(null);
    const data = new FormData(event.currentTarget as HTMLFormElement);
    const optional = (key: string): string | null => {
      const value = String(data.get(key) ?? "").trim();
      return value || null;
    };
    save.mutate({
      label: optional("label"),
      firstName: optional("firstName") ?? "",
      lastName: optional("lastName") ?? "",
      company: optional("company"),
      line1: String(data.get("line1") ?? "").trim(),
      line2: optional("line2"),
      city: String(data.get("city") ?? "").trim(),
      province: optional("province"),
      postalCode: optional("postalCode"),
      countryCode: String(data.get("countryCode") ?? "US").toUpperCase(),
      phone: optional("phone"),
      isDefaultShipping: data.get("isDefaultShipping") === "on",
      isDefaultBilling: data.get("isDefaultBilling") === "on",
    });
  }

  return (
    <form
      class="account-subform"
      onSubmit={handleSubmit}
      aria-label={
        props.editing.mode === "edit" ? "Edit address" : "Add address"
      }
    >
      <div class="account-form-grid">
        <label class="account-field account-field-wide">
          <span class="auth-label">Label (optional)</span>
          <input
            class="auth-input"
            name="label"
            type="text"
            placeholder="Home, Work"
            maxlength={120}
            value={initial()?.label ?? ""}
            disabled={save.isPending}
          />
        </label>
        <label class="account-field">
          <span class="auth-label">First name</span>
          <input
            class="auth-input"
            name="firstName"
            type="text"
            autocomplete="given-name"
            required
            maxlength={120}
            value={initial()?.firstName ?? ""}
            disabled={save.isPending}
          />
        </label>
        <label class="account-field">
          <span class="auth-label">Last name</span>
          <input
            class="auth-input"
            name="lastName"
            type="text"
            autocomplete="family-name"
            required
            maxlength={120}
            value={initial()?.lastName ?? ""}
            disabled={save.isPending}
          />
        </label>
        <label class="account-field account-field-wide">
          <span class="auth-label">Company (optional)</span>
          <input
            class="auth-input"
            name="company"
            type="text"
            autocomplete="organization"
            maxlength={160}
            value={initial()?.company ?? ""}
            disabled={save.isPending}
          />
        </label>
        <label class="account-field account-field-wide">
          <span class="auth-label">Address line 1</span>
          <input
            class="auth-input"
            name="line1"
            type="text"
            autocomplete="address-line1"
            required
            maxlength={200}
            value={initial()?.line1 ?? ""}
            disabled={save.isPending}
          />
        </label>
        <label class="account-field account-field-wide">
          <span class="auth-label">Address line 2 (optional)</span>
          <input
            class="auth-input"
            name="line2"
            type="text"
            autocomplete="address-line2"
            maxlength={200}
            value={initial()?.line2 ?? ""}
            disabled={save.isPending}
          />
        </label>
        <label class="account-field">
          <span class="auth-label">City</span>
          <input
            class="auth-input"
            name="city"
            type="text"
            autocomplete="address-level2"
            required
            maxlength={120}
            value={initial()?.city ?? ""}
            disabled={save.isPending}
          />
        </label>
        <label class="account-field">
          <span class="auth-label">State / province (optional)</span>
          <input
            class="auth-input"
            name="province"
            type="text"
            autocomplete="address-level1"
            maxlength={120}
            value={initial()?.province ?? ""}
            disabled={save.isPending}
          />
        </label>
        <label class="account-field">
          <span class="auth-label">Postal code</span>
          <input
            class="auth-input"
            name="postalCode"
            type="text"
            autocomplete="postal-code"
            maxlength={40}
            value={initial()?.postalCode ?? ""}
            disabled={save.isPending}
          />
        </label>
        <label class="account-field">
          <span class="auth-label">Country</span>
          <select
            class="auth-input"
            name="countryCode"
            autocomplete="country"
            required
            value={initial()?.countryCode?.toUpperCase() ?? "US"}
            disabled={save.isPending}
          >
            <For each={COUNTRIES}>
              {(country) => (
                <option value={country.code}>{country.name}</option>
              )}
            </For>
          </select>
        </label>
        <label class="account-field account-field-wide">
          <span class="auth-label">Phone (optional)</span>
          <input
            class="auth-input"
            name="phone"
            type="tel"
            autocomplete="tel"
            maxlength={60}
            value={initial()?.phone ?? ""}
            disabled={save.isPending}
          />
        </label>
      </div>

      <fieldset class="account-fieldset">
        <legend class="auth-label">Use as default</legend>
        <label class="account-toggle">
          <input
            type="checkbox"
            name="isDefaultShipping"
            checked={
              initial()
                ? initial()?.isDefaultShipping === true
                : props.isFirst
            }
            disabled={save.isPending}
          />
          <span class="account-toggle-title">Shipping address</span>
        </label>
        <label class="account-toggle">
          <input
            type="checkbox"
            name="isDefaultBilling"
            checked={
              initial()
                ? initial()?.isDefaultBilling === true
                : props.isFirst
            }
            disabled={save.isPending}
          />
          <span class="account-toggle-title">Billing address</span>
        </label>
      </fieldset>

      <Show when={formError()}>
        {(message) => (
          <p class="shop-error" role="alert">
            {message()}
          </p>
        )}
      </Show>
      <div class="account-form-foot">
        <button
          type="submit"
          class="account-button account-button-primary"
          disabled={save.isPending}
        >
          {save.isPending ? "Saving…" : "Save address"}
        </button>
        <button
          type="button"
          class="account-button"
          onClick={() => props.onCancel()}
          disabled={save.isPending}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function AddressesPanel() {
  const addresses = useQuery(accountAddressesQuery);
  const queryClient = useQueryClient();
  const [editing, setEditing] = createSignal<Editing | null>(null);
  const [status, setStatus] = createSignal<string | null>(null);
  const [deleteId, setDeleteId] = createSignal<string | null>(null);
  const [actionError, setActionError] = createSignal<string | null>(null);

  const remove = useMutation(() => ({
    mutationFn: (addressId: string) => deleteAccountAddress(addressId),
    onSuccess: (view) => {
      queryClient.setQueryData(accountAddressesQuery().queryKey, view);
      setDeleteId(null);
      setActionError(null);
      setStatus("Address removed.");
    },
    onError: (error) => {
      setActionError(errorText(error) ?? "Could not remove the address.");
    },
  }));

  const loadingMessage = () =>
    addresses.isError
      ? "Your addresses could not be loaded right now."
      : "Loading addresses…";

  function openCreate() {
    setStatus(null);
    setActionError(null);
    setDeleteId(null);
    setEditing({ mode: "create" });
  }

  function openEdit(address: AccountAddress) {
    setStatus(null);
    setActionError(null);
    setDeleteId(null);
    setEditing({ mode: "edit", address });
  }

  function cancelDelete() {
    setDeleteId(null);
    setActionError(null);
  }

  return (
    <AccountPanel id="account-addresses" title="Addresses" wide>
      <Show
        when={addresses.data}
        fallback={
          <p class="account-muted" role="status">
            {loadingMessage()}
          </p>
        }
      >
        {(view) => (
          <Show
            when={view().configured}
            fallback={
              <p class="account-muted">
                The shop backend is not configured yet.
              </p>
            }
          >
            <Show
              when={!view().error}
              fallback={
                <p class="shop-error" role="alert">
                  {view().error}
                </p>
              }
            >
              <div class="account-panel-toolbar">
                <button
                  type="button"
                  class="account-button"
                  onClick={openCreate}
                  disabled={editing() !== null}
                >
                  Add address
                </button>
              </div>

              <Show when={status()}>
                {(message) => (
                  <p class="account-muted" role="status">
                    {message()}
                  </p>
                )}
              </Show>
              <Show when={actionError()}>
                {(message) => (
                  <p class="shop-error" role="alert">
                    {message()}
                  </p>
                )}
              </Show>

              <Show when={editing()} keyed>
                {(edit) => (
                  <AddressForm
                    editing={edit}
                    isFirst={view().addresses.length === 0}
                    onCancel={() => setEditing(null)}
                    onSaved={(message) => {
                      setEditing(null);
                      setStatus(message);
                    }}
                  />
                )}
              </Show>

              <Show
                when={view().addresses.length > 0}
                fallback={
                  <p class="account-muted">No saved addresses yet.</p>
                }
              >
                <ul class="account-address-grid">
                  <For each={view().addresses}>
                    {(address) => (
                      <li>
                        <address class="account-address">
                          <Show when={address.label}>
                            {(label) => (
                              <span class="account-address-label caps">
                                {label()}
                              </span>
                            )}
                          </Show>
                          <Show when={fullName(address)}>
                            {(name) => (
                              <strong class="account-address-name">
                                {name()}
                              </strong>
                            )}
                          </Show>
                          <Show when={address.company}>
                            {(company) => <span>{company()}</span>}
                          </Show>
                          <Show when={address.line1}>
                            {(line) => <span>{line()}</span>}
                          </Show>
                          <Show when={address.line2}>
                            {(line) => <span>{line()}</span>}
                          </Show>
                          <Show when={cityLine(address)}>
                            {(line) => <span>{line()}</span>}
                          </Show>
                          <Show when={address.countryCode}>
                            {(code) => <span>{code().toUpperCase()}</span>}
                          </Show>
                          <Show when={address.phone}>
                            {(phone) => <span>{phone()}</span>}
                          </Show>
                          <Show
                            when={
                              address.isDefaultShipping ||
                              address.isDefaultBilling
                            }
                          >
                            <span class="account-tags">
                              <Show when={address.isDefaultShipping}>
                                <span class="account-tag caps">
                                  Default shipping
                                </span>
                              </Show>
                              <Show when={address.isDefaultBilling}>
                                <span class="account-tag caps">
                                  Default billing
                                </span>
                              </Show>
                            </span>
                          </Show>
                          <div class="account-address-actions">
                            <button
                              type="button"
                              class="account-text-button"
                              onClick={() => openEdit(address)}
                              disabled={
                                editing() !== null || remove.isPending
                              }
                            >
                              Edit
                            </button>
                            <Show
                              when={deleteId() === address.id}
                              fallback={
                                <button
                                  type="button"
                                  class="account-text-button"
                                  onClick={() => {
                                    setActionError(null);
                                    setDeleteId(address.id);
                                  }}
                                  disabled={
                                    editing() !== null || remove.isPending
                                  }
                                >
                                  Delete
                                </button>
                              }
                            >
                              <span class="account-delete-confirm">
                                <span class="account-muted">
                                  Delete this address?
                                </span>
                                <button
                                  type="button"
                                  class="account-text-button account-text-button-danger"
                                  onClick={() => remove.mutate(address.id)}
                                  disabled={remove.isPending}
                                >
                                  {remove.isPending
                                    ? "Removing…"
                                    : "Confirm delete"}
                                </button>
                                <button
                                  type="button"
                                  class="account-text-button"
                                  onClick={cancelDelete}
                                  disabled={remove.isPending}
                                >
                                  Cancel
                                </button>
                              </span>
                            </Show>
                          </div>
                        </address>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </Show>
          </Show>
        )}
      </Show>
    </AccountPanel>
  );
}
