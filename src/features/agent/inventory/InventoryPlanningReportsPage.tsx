import { Navigate } from 'react-router-dom'
import { inventoryAlertsPath } from './inventoryPlanningNavigation'

/** Compatibility entry: expiry risk is part of the consolidated inventory alerts. */
export default function InventoryPlanningReportsPage() {
  return <Navigate replace to={inventoryAlertsPath} />
}
