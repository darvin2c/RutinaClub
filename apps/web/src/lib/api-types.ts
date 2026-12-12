// Tipos del contrato (docs/API.md y docs/API-IA.md): vienen de @easygym/shared. Aquí solo alias que usa el panel.
import type { ApiError, BrandTokensOut, MeResponse } from "@easygym/shared/api-types"

export type {
  BillingSummary,
  BillingUser,
  ReportHighlight,
  ReportsOverview,
  ReportsProfessional,
} from "@easygym/shared/api-ia-types"
export type * from "@easygym/shared/api-types"

export type Me = MeResponse
export type BrandTokens = BrandTokensOut
export type ApiErrorBody = ApiError
