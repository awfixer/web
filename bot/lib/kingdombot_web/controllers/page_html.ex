defmodule KingdombotWeb.PageHTML do
  @moduledoc """
  This module contains pages rendered by PageController.

  See the `page_html` directory for all templates available.
  """
  use KingdombotWeb, :html

  embed_templates "page_html/*"

  def status_label(:connected), do: "Gateway connected"
  def status_label(:connecting), do: "Gateway connecting"
  def status_label(:disconnected), do: "Gateway disconnected"
  def status_label(:disabled), do: "Gateway disabled"
  def status_label(_state), do: "Unknown"

  def status_class(:connected), do: "is-ok"
  def status_class(:connecting), do: "is-warn"
  def status_class(:disconnected), do: "is-error"
  def status_class(:disabled), do: "is-muted"
  def status_class(_state), do: "is-muted"

  def configured_label(true), do: "Configured"
  def configured_label(_), do: "Not configured"

  def format_uptime(total_seconds) when is_integer(total_seconds) and total_seconds >= 0 do
    days = div(total_seconds, 86_400)
    hours = div(rem(total_seconds, 86_400), 3600)
    minutes = div(rem(total_seconds, 3600), 60)
    seconds = rem(total_seconds, 60)

    [
      days > 0 && "#{days}d",
      hours > 0 && "#{hours}h",
      minutes > 0 && "#{minutes}m",
      "#{seconds}s"
    ]
    |> Enum.filter(& &1)
    |> Enum.join(" ")
  end
end
