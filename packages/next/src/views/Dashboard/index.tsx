import type { RenderDashboardViewArgs } from '@payloadcms/ui/views/Dashboard'
import type React from 'react'

import { renderDashboardView } from '@payloadcms/ui/views/Dashboard'

export type { RenderDashboardViewArgs }

export { renderDashboardView } from '@payloadcms/ui/views/Dashboard'

export const DashboardView: React.FC<RenderDashboardViewArgs> = async (args) => {
  const { Dashboard } = await renderDashboardView(args)
  return Dashboard
}
