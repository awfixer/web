defmodule Kingdombot.HTTP.Adapter do
  @moduledoc """
  Behaviour for the low-level outbound HTTP transport.
  """

  @type response :: %{
          status: non_neg_integer(),
          headers: [{String.t(), String.t()}],
          body: binary()
        }

  @callback request(
              :get | :post,
              String.t(),
              [{String.t(), String.t()}],
              binary() | nil,
              keyword()
            ) :: {:ok, response()} | {:error, term()}
end
