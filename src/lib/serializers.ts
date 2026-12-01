import { decToNum, isoOrNull } from "@/lib/serialize";

/**
 * Serializers de domínio: convertem registros Prisma para o formato dos contratos
 * de API (Decimal → number, Date → ISO8601). Centralizados para consistência.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializeProperty(p: any) {
  return {
    id: p.id,
    name: p.name,
    address: p.address ?? null,
    city: p.city ?? null,
    district: p.district ?? null,
    area_hectares: decToNum(p.area_hectares),
    archived: p.archived_at != null,
    archived_at: isoOrNull(p.archived_at),
    created_at: p.created_at.toISOString(),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializePasture(p: any) {
  return {
    id: p.id,
    property_id: p.property_id,
    name: p.name,
    area_hectares: decToNum(p.area_hectares),
    archived: p.archived_at != null,
    archived_at: isoOrNull(p.archived_at),
    created_at: p.created_at.toISOString(),
  };
}

 
/**
 * Serializa um registro de rebanho (`AnimalBatch`). Desde a unificação de
 * 2026-08-04: `ear_tag` e `sex` podem ser nulos (quem trabalha por
 * categoria), `quantity` diz quantas cabeças o registro representa, e
 * `status` deixou de existir (quantidade 0 significa que não resta nada).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializeAnimal(a: any) {
  return {
    id: a.id,
    category_id: a.category_id,
    quantity: a.quantity,
    ear_tag: a.ear_tag ?? null,
    breed: a.breed ?? null,
    sex: a.sex ?? null,
    property_id: a.property_id,
    birth_date: isoOrNull(a.birth_date),
    average_weight: decToNum(a.average_weight),
    acquisition_cost: decToNum(a.acquisition_cost),
    acquired_at: a.acquired_at ? a.acquired_at.toISOString() : null,
    created_at: a.created_at.toISOString(),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializeWeightLog(w: any) {
  return {
    id: w.id,
    batch_id: w.batch_id,
    weight: decToNum(w.weight),
    measured_at: w.measured_at.toISOString(),
    created_at: w.created_at.toISOString(),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializeVaccination(v: any) {
  return {
    id: v.id,
    batch_id: v.batch_id,
    vaccine_id: v.vaccine_id,
    vaccine_name: v.vaccine?.name ?? null,
    applied_at: v.applied_at.toISOString(),
    next_due_at: isoOrNull(v.next_due_at),
    cost: decToNum(v.cost),
    created_at: v.created_at.toISOString(),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializeMovement(m: any) {
  return {
    id: m.id,
    batch_id: m.batch_id,
    movement_type: m.movement_type,
    from_property_id: m.from_property_id ?? null,
    to_property_id: m.to_property_id ?? null,
    value: decToNum(m.value),
    notes: m.notes ?? null,
    occurred_at: m.occurred_at.toISOString(),
    created_at: m.created_at.toISOString(),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializePlot(p: any) {
  return {
    id: p.id,
    name: p.name,
    property_id: p.property_id,
    area_hectares: decToNum(p.area_hectares),
    current_crop: p.current_crop ?? null,
    created_at: p.created_at.toISOString(),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializeCycle(c: any) {
  return {
    id: c.id,
    plot_id: c.plot_id,
    crop_name: c.crop_name,
    planted_at: isoOrNull(c.planted_at),
    expected_harvest_at: isoOrNull(c.expected_harvest_at),
    harvested_at: isoOrNull(c.harvested_at),
    yield_amount: decToNum(c.yield_amount),
    yield_unit: c.yield_unit ?? null,
    status: c.status,
    created_at: c.created_at.toISOString(),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializeServiceClient(c: any) {
  return {
    id: c.id,
    name: c.name,
    document: c.document ?? null,
    phone: c.phone ?? null,
    email: c.email ?? null,
    notes: c.notes ?? null,
    created_at: c.created_at.toISOString(),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializeService(s: any) {
  return {
    id: s.id,
    name: s.name,
    pricing_type: s.pricing_type,
    unit_price: decToNum(s.unit_price),
    created_at: s.created_at.toISOString(),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializeServiceOrder(o: any) {
  return {
    id: o.id,
    service_client_id: o.service_client_id,
    service_id: o.service_id,
    description: o.description ?? null,
    quantity: decToNum(o.quantity),
    total_value: decToNum(o.total_value),
    performed_at: isoOrNull(o.performed_at),
    status: o.status,
    created_at: o.created_at.toISOString(),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializeFinancialEntry(e: any) {
  return {
    id: e.id,
    entry_type: e.entry_type,
    category: e.category ?? null,
    amount: decToNum(e.amount),
    related_module: e.related_module,
    related_id: e.related_id ?? null,
    due_date: isoOrNull(e.due_date),
    paid_at: isoOrNull(e.paid_at),
    status: e.status,
    notes: e.notes ?? null,
    created_at: e.created_at.toISOString(),
    // Módulo 35, fase 1. Extensão aditiva: quem já consumia este contrato não
    // quebra, e quem precisa do parcial passa a ter.
    property_id: e.property_id ?? null,
    contact_id: e.contact_id ?? null,
    // Frente 1 do Empório (aditivo): o cliente e o fornecedor próprios do Empório.
    emporio_customer_id: e.emporio_customer_id ?? null,
    emporio_supplier_id: e.emporio_supplier_id ?? null,
    payment_method: e.payment_method ?? null,
  };
}

/** Um pagamento contra um lançamento (Módulo 35, fase 1). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializeFinancialPayment(p: any) {
  return {
    id: p.id,
    entry_id: p.entry_id,
    amount: decToNum(p.amount),
    paid_at: p.paid_at.toISOString(),
    method: p.method ?? null,
    notes: p.notes ?? null,
    created_at: p.created_at.toISOString(),
    // Entrega 2a do Empório (aditivo): a baixa negativa aponta para a original, e a original estornada por inteiro
    // traz quando. A fazenda nunca tem estorno, então sai sempre nulo para ela.
    reverses_payment_id: p.reverses_payment_id ?? null,
    reversed_at: isoOrNull(p.reversed_at),
    settlement_id: p.settlement_id ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializeInput(i: any) {
  return {
    id: i.id,
    cycle_id: i.cycle_id,
    input_type: i.input_type,
    name: i.name,
    quantity: decToNum(i.quantity),
    unit: i.unit ?? null,
    cost: decToNum(i.cost),
    applied_at: isoOrNull(i.applied_at),
    created_at: i.created_at.toISOString(),
  };
}

/**
 * Um item da Lista de Compra (Módulo 36).
 *
 * `product_name` e `property_name` viajam junto porque a lista é lida muito
 * mais do que escrita, e sem eles toda tela e todo handler do WhatsApp
 * precisaria de uma segunda consulta só para dizer "10 sacas de sal mineral da
 * Fazenda Santa Helena".
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function serializeShoppingItem(i: any) {
  return {
    id: i.id,
    description: i.description,
    product_id: i.product_id ?? null,
    product_name: i.product?.name ?? null,
    quantity: decToNum(i.quantity),
    unit: i.unit ?? null,
    property_id: i.property_id ?? null,
    property_name: i.property?.name ?? null,
    establishment_id: i.establishment_id ?? null,
    establishment_name: i.establishment?.name ?? null,
    category_id: i.category_id ?? null,
    category_name: i.category?.name ?? null,
    purpose: i.purpose ?? null,
    priority: i.priority,
    place: i.place ?? null,
    notes: i.notes ?? null,
    status: i.status,
    negotiation_id: i.negotiation_id ?? null,
    resolved_at: isoOrNull(i.resolved_at),
    created_at: i.created_at.toISOString(),
  };
}
