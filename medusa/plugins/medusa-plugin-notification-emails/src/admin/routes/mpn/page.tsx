import { defineRouteConfig } from "@medusajs/admin-sdk"
import { SingleColumnPage } from "../../components/layout/pages"
import { TemplatesTypes } from "../../builder/templates/templates-types"

const NotificationsPage = () => {
  return (
    <SingleColumnPage
      widgets={{
        before: [],
        after: [],
      }}
    >
      <TemplatesTypes />
    </SingleColumnPage>
  )
}

export const config = defineRouteConfig({
  label: "Notifications",
})

export default NotificationsPage
