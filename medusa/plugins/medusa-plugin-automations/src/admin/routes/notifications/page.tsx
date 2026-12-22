import { defineRouteConfig } from "@medusajs/admin-sdk"
import { ListBullet } from "@medusajs/icons"
import { SingleColumnPage } from "../../components/layout/pages"
import { AutomationsList } from "../../automations/automations-list"

const NotificationsPage = () => {
  return (
    <SingleColumnPage
      widgets={{
        before: [],
        after: [],
      }}
    >
      <AutomationsList />
    </SingleColumnPage>
  )
}

export const config = defineRouteConfig({
  label: "Automations",
  icon: ListBullet,
})

export default NotificationsPage
