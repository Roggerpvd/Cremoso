import { AppError } from './errors'
import { supabase } from './supabase'
import type {
  BoletaLine, DeliveryCustomer, DocType, PaymentMethod, OrderStatus, Profile, PublicOrder, SalesReport, TableInfo,
} from './types'

export interface LineInput { product_id: string; quantity: number; notes?: string }

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  try {
    const { data, error } = await supabase.rpc(fn, args)
    if (error) throw new AppError(error)
    return data as T
  } catch (e) {
    throw e instanceof AppError ? e : new AppError(e)
  }
}

/** Ejecuta una consulta/mutación de tabla y lanza AppError si falla. */
export async function q<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  try {
    const { data, error } = await p
    if (error) throw new AppError(error)
    return data as T
  } catch (e) {
    throw e instanceof AppError ? e : new AppError(e)
  }
}

/** Llama a la Edge Function staff-admin y convierte sus errores en AppError (códigos traducibles). */
async function staffAdmin<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('staff-admin', { body })
  if (error) {
    // "Failed to send a request to the Edge Function" = el navegador no llegó a la función (no publicada, nombre distinto o bloqueada por CORS)
    if ((error as { name?: string }).name === 'FunctionsFetchError' || (error as { name?: string }).name === 'FunctionsRelayError') throw new AppError({ message: 'FUNCTION_UNREACHABLE' })
    // FunctionsHttpError trae la respuesta en error.context; FunctionsFetchError = sin red
    let code = ''
    try { code = (await (error as unknown as { context: Response }).context.json())?.error ?? '' } catch { /* sin cuerpo */ }
    if (!code && /not found|404/i.test(String(error.message))) code = 'FUNCTION_NOT_DEPLOYED'
    throw new AppError({ message: code || error.message })
  }
  if (data?.error) throw new AppError({ message: String(data.error) })
  return data as T
}

export const api = {
  myProfile: () => rpc<Profile | null>('get_my_profile'),

  // Público (QR)
  /** Abre (o reutiliza) la sesión de la mesa al escanear el QR. */
  openTableSession: (token: string, sessionId?: string | null) =>
    rpc<TableInfo>('open_table_session', { p_token: token, p_session_id: sessionId ?? null }),
  publicInfo: () => rpc<{ restaurant: string; currency: string; delivery_enabled: boolean; delivery_whatsapp: string | null; delivery_fee: number; delivery_min_order: number }>('get_public_info'),
  createQrOrder: (token: string, sessionId: string | null, items: LineInput[], requestId: string, note?: string) =>
    rpc<{ order_id: string; order_number: number; status: OrderStatus; total: number; duplicate: boolean; awaiting_confirmation: boolean }>(
      'create_qr_order', { p_token: token, p_items: items, p_request_id: requestId, p_note: note || null, p_session_id: sessionId }),
  tableOrders: (token: string, sessionId: string | null) => rpc<PublicOrder[]>('get_table_orders', { p_token: token, p_session_id: sessionId }),

  // Personal
  createStaffOrder: (tableId: string | null, items: LineInput[], note: string | undefined, requestId: string) =>
    rpc<{ order_id: string; order_number: number; total: number }>(
      'create_staff_order', { p_table_id: tableId, p_items: items, p_note: note || null, p_request_id: requestId }),
  replaceOrderItems: (orderId: string, items: LineInput[], note?: string) =>
    rpc<{ order_id: string; total: number }>('replace_order_items', { p_order_id: orderId, p_items: items, p_note: note ?? null }),
  updateDeliveryFee: (orderId: string, fee: number) =>
    rpc<{ order_id: string; delivery_fee: number; total: number }>('update_delivery_fee', { p_order_id: orderId, p_delivery_fee: fee }),
  setOrderStatus: (orderId: string, status: OrderStatus) =>
    rpc<{ order_id: string; status: OrderStatus }>('set_order_status', { p_order_id: orderId, p_status: status }),
  cancelOrder: (orderId: string, reason?: string) =>
    rpc<{ order_id: string }>('cancel_order', { p_order_id: orderId, p_reason: reason || null }),
  /** Elimina un pedido sin cobrar (queda registrado como cancelado). Si la base de datos aún no tiene `delete_order`, usa `cancel_order`. */
  deleteOrder: async (orderId: string, reason?: string): Promise<{ order_id: string }> => {
    try {
      return await rpc<{ order_id: string }>('delete_order', { p_order_id: orderId, p_reason: reason || null })
    } catch (e) {
      if (/could not find the function|schema cache/i.test(e instanceof Error ? e.message : String(e))) {
        return rpc<{ order_id: string }>('cancel_order', { p_order_id: orderId, p_reason: reason || 'Eliminado desde Caja' })
      }
      throw e
    }
  },
  registerPayment: (orderIds: string[], method: PaymentMethod, reference?: string) =>
    rpc<{ group_id: string; total: number; orders: number }>(
      'register_payment', { p_order_ids: orderIds, p_method: method, p_reference: reference || null }),
  /** Cambia el método (y referencia) de un cobro ya registrado. */
  updatePaymentMethod: (groupId: string, method: PaymentMethod, reference?: string) =>
    rpc<{ group_id: string; method: PaymentMethod }>('update_payment_method', { p_group_id: groupId, p_method: method, p_reference: reference || null }),
  /** Devuelve un cobro a «Por cobrar» (anula el cobro actual y lo conserva como historial) para modificar los pedidos. */
  reopenPaidGroup: (groupId: string) => rpc<{ group_id: string; orders: number }>('reopen_paid_group', { p_group_id: groupId }),
  /** Elimina una cobrada: anula el pago y elimina sus pedidos. Si la base aún no tiene `delete_paid_group`, la hace en dos pasos (retornar + eliminar cada pedido). */
  deletePaidGroup: async (groupId: string, orderIds: string[], reason?: string): Promise<void> => {
    try {
      await rpc('delete_paid_group', { p_group_id: groupId, p_reason: reason || null })
    } catch (e) {
      if (!/could not find the function|schema cache/i.test(e instanceof Error ? e.message : String(e))) throw e
      await rpc('reopen_paid_group', { p_group_id: groupId })
      for (const id of orderIds) await api.deleteOrder(id, reason)
    }
  },
  /** Clientes de delivery ya registrados que coinciden con el celular (desde 3 dígitos) o el nombre (desde 2 letras). */
  findDeliveryCustomers: async (query: string) => (await rpc<DeliveryCustomer[] | null>('find_delivery_customers', { p_query: query })) ?? [],
  /** Fija el total de una pre-cuenta (pedidos sin cobrar) o de un ticket (todos los pedidos de un cobro). */
  adjustOrdersTotal: (orderIds: string[], total: number) =>
    rpc<{ total: number; changed: boolean; paid?: boolean }>('adjust_orders_total', { p_order_ids: orderIds, p_total: total }),
  /** Edita los datos del cliente (delivery) y la nota de un pedido, cobrado o no. */
  updateOrderCustomer: (orderId: string, d: { name: string; phone: string; address: string; reference?: string; changeFor?: number | null; note?: string }) =>
    rpc<{ order_id: string }>('update_order_customer', {
      p_order_id: orderId, p_name: d.name, p_phone: d.phone, p_address: d.address, p_reference: d.reference || null,
      p_change_for: d.changeFor ?? null, p_note: d.note ?? null }),
  /** Cambia la fecha y hora de un cobro (y el día del pedido en los reportes). */
  updatePaidDate: (groupId: string, paidAt: string) =>
    rpc<{ group_id: string; moved: boolean }>('update_paid_date', { p_group_id: groupId, p_paid_at: paidAt }),
  adminUpdateUser: (userId: string, roleId: number | null, fullName: string, active: boolean) =>
    rpc<{ user_id: string }>('admin_update_user', { p_user_id: userId, p_role_id: roleId, p_full_name: fullName, p_is_active: active }),
  createDeliveryOrder: (d: { items: LineInput[]; name: string; phone: string; address: string; reference?: string; fee?: number | null; changeFor?: number | null; note?: string }, requestId: string) =>
    rpc<{ order_id: string; order_number: number; status: OrderStatus; total: number; delivery_fee: number; duplicate: boolean }>('create_delivery_order', {
      p_items: d.items, p_name: d.name, p_phone: d.phone, p_address: d.address, p_reference: d.reference || null,
      p_fee: d.fee ?? null, p_change_for: d.changeFor ?? null, p_note: d.note || null, p_request_id: requestId }),
  dispatchDelivery: (orderId: string, driver: string) => rpc<{ order_id: string }>('dispatch_delivery', { p_order_id: orderId, p_driver: driver || null }),
  undoDispatchDelivery: (orderId: string) => rpc<{ order_id: string }>('undo_dispatch_delivery', { p_order_id: orderId }),
  confirmQrOrder: (orderId: string) => rpc<{ order_id: string }>('confirm_qr_order', { p_order_id: orderId }),
  rejectQrOrder: (orderId: string, reason?: string) => rpc<{ order_id: string }>('reject_qr_order', { p_order_id: orderId, p_reason: reason ?? null }),
  deleteStaffUser: (userId: string) => staffAdmin<{ user_id: string }>({ action: 'delete', user_id: userId }),
  saveRole: (id: number | null, label: string, permissions: string[]) =>
    rpc<{ role_id: number; name: string }>('admin_save_role', { p_id: id, p_label: label, p_permissions: permissions }),
  deleteRole: (id: number) => rpc<{ role_id: number }>('admin_delete_role', { p_id: id }),
  /** Crea una cuenta (usuario + contraseña) mediante la Edge Function staff-admin. */
  createStaffUser: (username: string, password: string, fullName: string, roleId: number | null) =>
    staffAdmin<{ user_id: string }>({ action: 'create', username, password, full_name: fullName, role_id: roleId }),
  setStaffPassword: (userId: string, password: string) =>
    staffAdmin<{ user_id: string }>({ action: 'set_password', user_id: userId, password }),
  regenerateToken: (tableId: string) => rpc<string>('regenerate_table_token', { p_table_id: tableId }),
  deleteTable: (tableId: string) => rpc<{ number: number; kept_history: boolean }>('delete_table', { p_table_id: tableId }),
  registerBoleta: (groupId: string, customerName: string, docType: DocType | null, docNumber: string | null, items: BoletaLine[]) =>
    rpc<{ receipt_id: string; total: number; status: string }>('register_boleta', {
      p_group_id: groupId, p_customer_name: customerName, p_doc_type: docType, p_doc_number: docNumber, p_items: items }),
  markBoletaIssued: (receiptId: string, sunatRef: string) =>
    rpc<{ receipt_id: string; sunat_ref: string }>('mark_boleta_issued', { p_receipt_id: receiptId, p_sunat_ref: sunatRef }),
  voidBoleta: (receiptId: string) => rpc<{ receipt_id: string }>('void_boleta', { p_receipt_id: receiptId }),
  salesReport: (from: string, to: string) => rpc<SalesReport>('sales_report', { p_from: from, p_to: to }),
}
