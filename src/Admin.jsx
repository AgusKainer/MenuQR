import { useEffect, useState } from 'react'
import { apiRequest, clearSessionId } from './api'
import ThemeToggle from './ThemeToggle'
import './Admin.css'

const formatPrice = (price) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(price)

const formatDate = (date) =>
  new Intl.DateTimeFormat('es-AR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(date))

const argentinaDay = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return `${values.year}-${values.month}-${values.day}`
}

const formatDay = (day) =>
  new Intl.DateTimeFormat('es-AR', {
    dateStyle: 'full',
    timeZone: 'America/Argentina/Buenos_Aires',
  }).format(new Date(`${day}T12:00:00-03:00`))

const emptyProduct = () => ({
  id: '',
  name: '',
  description: '',
  category: '',
  price: '',
  emoji: '🍽️',
  ingredients: '',
})

function productToForm(product) {
  return {
    id: product?.id || '',
    name: product?.name || '',
    description: product?.description || '',
    category: product?.category || '',
    price: product?.price ?? '',
    emoji: product?.emoji || '🍽️',
    ingredients: (product?.ingredients || [])
      .map((ingredient) =>
        ingredient.included
          ? ingredient.name
          : `${ingredient.name} | extra | ${ingredient.price}`,
      )
      .join('\n'),
  }
}

function parseIngredients(text, existingIngredients) {
  const previous = new Map(
    existingIngredients.map((ingredient) => [ingredient.name.toLowerCase(), ingredient.id]),
  )
  const usedIds = new Set()
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      const [rawName, rawType, rawPrice, ...extra] = line.split('|').map((part) => part.trim())
      const name = rawName
      const included = !rawType
      if (extra.length || (rawType && rawType !== 'extra') || !name) {
        throw new Error('Usá una línea por ingrediente: “Nombre” o “Nombre | extra | precio”.')
      }
      const price = included ? 0 : Number(rawPrice)
      if (!included && (!Number.isSafeInteger(price) || price < 0)) {
        throw new Error(`Indicá un precio válido para el ingrediente “${name}”.`)
      }
      const baseId = previous.get(name.toLowerCase()) ||
        name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-|-$/g, '') ||
        `ingrediente-${index + 1}`
      let id = baseId
      let suffix = 2
      while (usedIds.has(id)) id = `${baseId}-${suffix++}`
      usedIds.add(id)
      return { id, name, included, ...(included ? {} : { price }) }
    })
}

async function loadAdminData(role, day) {
  const [ordersResult, salesResult] = await Promise.all([
    apiRequest('/api/orders?status=pending'),
    role === 'owner'
      ? apiRequest(`/api/sales?date=${encodeURIComponent(day)}`)
      : Promise.resolve({ sales: [], dailyMetrics: null }),
  ])
  return {
    orders: ordersResult.orders,
    sales: salesResult.sales,
    dailyMetrics: salesResult.dailyMetrics,
  }
}

function IngredientChanges({ item }) {
  if (!item.addedIngredients.length && !item.removedIngredients.length) {
    return <p className="admin-default-ingredients">Sin cambios de ingredientes</p>
  }

  return (
    <div className="admin-ingredient-changes">
      {item.removedIngredients.map((ingredient) => (
        <span className="ingredient-removed" key={`removed-${ingredient}`}>
          − {ingredient}
        </span>
      ))}
      {item.addedIngredients.map((ingredient) => (
        <span className="ingredient-added" key={`added-${ingredient}`}>
          + {ingredient}
        </span>
      ))}
    </div>
  )
}

function OrderCard({ order, onDelivered, busy }) {
  return (
    <article className="admin-order-card">
      <header className="admin-order-card-header">
        <div>
          <span className="admin-order-number">Pedido #{order.orderNumber}</span>
          <time dateTime={order.createdAt}>{formatDate(order.createdAt)}</time>
        </div>
        <strong>{formatPrice(order.totalAmount)}</strong>
      </header>
      <div className="admin-order-items">
        {order.items.map((item) => (
          <section className="admin-order-item" key={item.id}>
            <div className="admin-item-heading">
              <strong>{item.quantity} × {item.productName}</strong>
              <span>{formatPrice(item.unitPrice * item.quantity)}</span>
            </div>
            <IngredientChanges item={item} />
          </section>
        ))}
      </div>
      <footer className="admin-order-card-footer">
        <span>Pago simulado · {order.paymentMethod === 'qr' ? 'QR' : 'Alias'}</span>
        <button
          disabled={busy}
          onClick={() => onDelivered(order.id)}
          type="button"
        >
          {busy ? 'Guardando…' : 'Marcar entregado'}
        </button>
      </footer>
    </article>
  )
}

function Admin() {
  const [user, setUser] = useState({ email: '', role: '' })
  const [authenticated, setAuthenticated] = useState(false)
  const [checkingSession, setCheckingSession] = useState(true)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [orders, setOrders] = useState([])
  const [sales, setSales] = useState([])
  const [dailyMetrics, setDailyMetrics] = useState(null)
  const [salesDate, setSalesDate] = useState(argentinaDay)
  const [employees, setEmployees] = useState([])
  const [menuProducts, setMenuProducts] = useState([])
  const [productForm, setProductForm] = useState(null)
  const [employeeEdits, setEmployeeEdits] = useState({})
  const [pageError, setPageError] = useState('')
  const [loginError, setLoginError] = useState('')
  const [employeeMessage, setEmployeeMessage] = useState('')
  const [employeeError, setEmployeeError] = useState('')
  const [employeeEmail, setEmployeeEmail] = useState('')
  const [employeePassword, setEmployeePassword] = useState('')
  const [busyOrderId, setBusyOrderId] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    apiRequest('/api/auth/me')
      .then(({ user: currentUser }) => {
        if (active) {
          setUser(currentUser)
          setAuthenticated(true)
        }
      })
      .catch((error) => {
        if (active && error.status !== 401) {
          setPageError(error.message)
        }
      })
      .finally(() => {
        if (active) setCheckingSession(false)
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!authenticated) return undefined

    let active = true
    const refresh = async () => {
      try {
        const data = await loadAdminData(user.role, salesDate)
        if (active) {
          setOrders(data.orders)
          setSales(data.sales)
          setDailyMetrics(data.dailyMetrics)
          setPageError('')
        }
      } catch (error) {
        if (active) {
          setPageError(error.message)
          if (error.status === 401) setAuthenticated(false)
        }
      }
    }

    refresh()
    const timer = window.setInterval(refresh, 10000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [authenticated, user.role, salesDate])

  useEffect(() => {
    if (!authenticated || user.role !== 'owner') return undefined

    let active = true
    Promise.all([
      apiRequest('/api/auth/employees'),
      apiRequest('/api/menu/products'),
    ])
      .then(([employeeResult, productResult]) => {
        if (active) {
          setEmployees(employeeResult.employees)
          setMenuProducts(productResult.products)
        }
      })
      .catch((error) => {
        if (active) setPageError(error.message)
      })
    return () => {
      active = false
    }
  }, [authenticated, user.role])

  const refreshNow = async () => {
    setBusy(true)
    try {
      const data = await loadAdminData(user.role, salesDate)
      setOrders(data.orders)
      setSales(data.sales)
      setDailyMetrics(data.dailyMetrics)
      setPageError('')
    } catch (error) {
      setPageError(error.message)
    } finally {
      setBusy(false)
    }
  }

  const signIn = async (event) => {
    event.preventDefault()
    setLoginError('')
    setBusy(true)
    try {
      const result = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      })
      setUser(result.user)
      setAuthenticated(true)
      setPassword('')
    } catch (error) {
      setLoginError(error.message)
    } finally {
      setBusy(false)
    }
  }

  const signOut = async () => {
    setBusy(true)
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' })
      clearSessionId()
      setAuthenticated(false)
      setUser({ email: '', role: '' })
      setOrders([])
      setSales([])
      setDailyMetrics(null)
      setEmployees([])
      setMenuProducts([])
      setPageError('')
    } catch (error) {
      setPageError(error.message)
    } finally {
      setBusy(false)
    }
  }

  const markDelivered = async (orderId) => {
    setBusyOrderId(orderId)
    setPageError('')
    try {
      await apiRequest(`/api/orders/${orderId}/deliver`, { method: 'POST' })
      await refreshNow()
    } catch (error) {
      setPageError(error.message)
    } finally {
      setBusyOrderId('')
    }
  }

  const createEmployee = async (event) => {
    event.preventDefault()
    setEmployeeError('')
    setEmployeeMessage('')
    setBusy(true)
    try {
      const result = await apiRequest('/api/auth/employees', {
        method: 'POST',
        body: JSON.stringify({
          email: employeeEmail,
          password: employeePassword,
        }),
      })
      setEmployeeEmail('')
      setEmployeePassword('')
      setEmployees((current) =>
        [...current, { ...result.user, createdAt: new Date().toISOString() }]
          .sort((first, second) => first.email.localeCompare(second.email)),
      )
      setEmployeeMessage(`Cuenta creada para ${result.user.email}.`)
    } catch (error) {
      setEmployeeError(error.message)
    } finally {
      setBusy(false)
    }
  }

  const updateEmployee = async (event, employee) => {
    event.preventDefault()
    const changes = employeeEdits[employee.id] || {}
    setEmployeeError('')
    setEmployeeMessage('')
    setBusy(true)
    try {
      const body = { email: changes.email || employee.email }
      if (changes.password) body.password = changes.password
      const result = await apiRequest(`/api/auth/employees/${employee.id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      })
      setEmployees((current) =>
        current
          .map((item) => item.id === employee.id ? { ...item, ...result.user } : item)
          .sort((first, second) => first.email.localeCompare(second.email)),
      )
      setEmployeeEdits((current) => ({ ...current, [employee.id]: {} }))
      setEmployeeMessage(`Datos actualizados para ${result.user.email}.`)
    } catch (error) {
      setEmployeeError(error.message)
    } finally {
      setBusy(false)
    }
  }

  const removeEmployee = async (employee) => {
    if (!window.confirm(`¿Dar de baja la cuenta de ${employee.email}?`)) return
    setEmployeeError('')
    setEmployeeMessage('')
    setBusy(true)
    try {
      await apiRequest(`/api/auth/employees/${employee.id}`, { method: 'DELETE' })
      setEmployees((current) => current.filter((item) => item.id !== employee.id))
      setEmployeeMessage(`Se dio de baja la cuenta de ${employee.email}.`)
    } catch (error) {
      setEmployeeError(error.message)
    } finally {
      setBusy(false)
    }
  }

  const saveProduct = async (event) => {
    event.preventDefault()
    const existing = menuProducts.find((product) => product.id === productForm.id)
    setPageError('')
    setEmployeeMessage('')
    setBusy(true)
    try {
      const body = {
        name: productForm.name,
        description: productForm.description,
        category: productForm.category,
        price: Number(productForm.price),
        emoji: productForm.emoji,
        ingredients: parseIngredients(productForm.ingredients, existing?.ingredients || []),
        ...(existing ? { available: existing.available } : {}),
      }
      const result = await apiRequest(
        existing ? `/api/menu/products/${existing.id}` : '/api/menu/products',
        { method: existing ? 'PATCH' : 'POST', body: JSON.stringify(body) },
      )
      setMenuProducts((current) =>
        existing
          ? current.map((product) => product.id === existing.id ? result.product : product)
          : [...current, result.product],
      )
      setProductForm(null)
      setEmployeeMessage(existing ? 'Producto actualizado.' : 'Producto agregado al menú.')
    } catch (error) {
      setPageError(error.message)
    } finally {
      setBusy(false)
    }
  }

  const setProductAvailability = async (product, available) => {
    setPageError('')
    setBusy(true)
    try {
      if (!available) {
        await apiRequest(`/api/menu/products/${product.id}`, { method: 'DELETE' })
        setMenuProducts((current) =>
          current.map((item) => item.id === product.id ? { ...item, available: false } : item),
        )
      } else {
        const result = await apiRequest(`/api/menu/products/${product.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ ...product, available: true }),
        })
        setMenuProducts((current) =>
          current.map((item) => item.id === product.id ? result.product : item),
        )
      }
    } catch (error) {
      setPageError(error.message)
    } finally {
      setBusy(false)
    }
  }

  const resetDailyMetrics = async () => {
    if (salesDate !== argentinaDay()) return
    if (!window.confirm('Se reiniciarán los contadores de hoy. Los pedidos y el registro de ventas no se modificarán.')) {
      return
    }
    setBusy(true)
    setPageError('')
    try {
      await apiRequest('/api/sales/reset', { method: 'POST' })
      const data = await loadAdminData(user.role, salesDate)
      setOrders(data.orders)
      setSales(data.sales)
      setDailyMetrics(data.dailyMetrics)
    } catch (error) {
      setPageError(error.message)
    } finally {
      setBusy(false)
    }
  }

  if (checkingSession) {
    return <main className="admin-page"><p className="admin-loading">Verificando acceso…</p></main>
  }

  if (!authenticated) {
    return (
      <main className="admin-page admin-login-page">
        <div className="admin-login-header">
          <a className="admin-brand" href="/">bocado<span>.</span><small>PERSONAL</small></a>
          <ThemeToggle />
        </div>
        <form className="admin-login-card" onSubmit={signIn}>
          <p className="admin-eyebrow">ACCESO DEL LOCAL</p>
          <h1>Ingresar al panel</h1>
          <p className="admin-muted">Solo para dueños y personal autorizado.</p>
          {pageError && <p className="admin-alert" role="alert">{pageError}</p>}
          <label>
            Email
            <input
              autoComplete="username"
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </label>
          <label>
            Contraseña
            <input
              autoComplete="current-password"
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>
          {loginError && <p className="admin-alert" role="alert">{loginError}</p>}
          <button className="admin-primary-button" disabled={busy} type="submit">
            {busy ? 'Ingresando…' : 'Ingresar'}
          </button>
          <a className="admin-back-link" href="/">Volver al menú</a>
        </form>
      </main>
    )
  }

  const salesByDay = sales.reduce((groups, sale) => {
    const day = argentinaDay(new Date(sale.deliveredAt))
    groups[day] = [...(groups[day] || []), sale]
    return groups
  }, {})

  return (
    <main className="admin-page">
      <header className="admin-topbar">
        <a className="admin-brand" href="/">bocado<span>.</span><small>PERSONAL</small></a>
        <div className="admin-account">
          <span>{user.email} · {user.role === 'owner' ? 'Dueño' : 'Personal'}</span>
          <ThemeToggle />
          <button disabled={busy} onClick={signOut} type="button">Cerrar sesión</button>
        </div>
      </header>
      <div className="admin-content">
        <div className="admin-title-row">
          <div>
            <p className="admin-eyebrow">GESTIÓN DEL LOCAL</p>
            <h1>Pedidos y ventas</h1>
            <p className="admin-muted">Los pedidos nuevos aparecen automáticamente cada 10 segundos.</p>
          </div>
          <button className="admin-refresh" disabled={busy} onClick={refreshNow} type="button">
            Actualizar
          </button>
        </div>

        {pageError && <p className="admin-alert" role="alert">{pageError}</p>}

        {user.role === 'owner' && (
          <details className="employee-management">
            <summary>Administrar personal</summary>
            <form onSubmit={createEmployee}>
              <label>
                Email del empleado
                <input
                  autoComplete="off"
                  onChange={(event) => setEmployeeEmail(event.target.value)}
                  required
                  type="email"
                  value={employeeEmail}
                />
              </label>
              <label>
                Contraseña temporal (mínimo 12 caracteres)
                <input
                  autoComplete="new-password"
                  minLength={12}
                  onChange={(event) => setEmployeePassword(event.target.value)}
                  required
                  type="password"
                  value={employeePassword}
                />
              </label>
              <button className="admin-primary-button" disabled={busy} type="submit">
                Crear cuenta
              </button>
            </form>
            {employees.length > 0 && (
              <div className="admin-managed-list">
                {employees.map((employee) => {
                  const edit = employeeEdits[employee.id] || {}
                  return (
                    <form
                      className="admin-managed-item"
                      key={employee.id}
                      onSubmit={(event) => updateEmployee(event, employee)}
                    >
                      <label>
                        Email
                        <input
                          autoComplete="off"
                          onChange={(event) => setEmployeeEdits((current) => ({
                            ...current,
                            [employee.id]: { ...current[employee.id], email: event.target.value },
                          }))}
                          required
                          type="email"
                          value={edit.email ?? employee.email}
                        />
                      </label>
                      <label>
                        Nueva contraseña (opcional)
                        <input
                          autoComplete="new-password"
                          minLength={12}
                          onChange={(event) => setEmployeeEdits((current) => ({
                            ...current,
                            [employee.id]: { ...current[employee.id], password: event.target.value },
                          }))}
                          type="password"
                          value={edit.password || ''}
                        />
                      </label>
                      <button className="admin-secondary-button" disabled={busy} type="submit">
                        Guardar
                      </button>
                      <button
                        className="admin-danger-button"
                        disabled={busy}
                        onClick={() => removeEmployee(employee)}
                        type="button"
                      >
                        Dar de baja
                      </button>
                    </form>
                  )
                })}
              </div>
            )}
            {employeeMessage && <p className="admin-success" role="status">{employeeMessage}</p>}
            {employeeError && <p className="admin-alert" role="alert">{employeeError}</p>}
          </details>
        )}

        {user.role === 'owner' && (
          <details className="employee-management admin-menu-management">
            <summary>Administrar menú</summary>
            <p className="admin-muted">
              Ingredientes: uno por línea; para un extra usá “Nombre | extra | precio”.
            </p>
            <button
              className="admin-primary-button admin-add-product"
              onClick={() => setProductForm(emptyProduct())}
              type="button"
            >
              Agregar producto
            </button>
            {productForm && (
              <form className="admin-product-form" onSubmit={saveProduct}>
                <label>
                  Nombre
                  <input
                    maxLength={160}
                    onChange={(event) => setProductForm({ ...productForm, name: event.target.value })}
                    required
                    value={productForm.name}
                  />
                </label>
                <label>
                  Descripción
                  <input
                    maxLength={1000}
                    onChange={(event) => setProductForm({ ...productForm, description: event.target.value })}
                    required
                    value={productForm.description}
                  />
                </label>
                <label>
                  Categoría
                  <input
                    maxLength={80}
                    onChange={(event) => setProductForm({ ...productForm, category: event.target.value })}
                    placeholder="Ej.: Hamburguesas, Bebidas, Postres"
                    required
                    value={productForm.category}
                  />
                </label>
                <label>
                  Precio (ARS)
                  <input
                    min="0"
                    onChange={(event) => setProductForm({ ...productForm, price: event.target.value })}
                    required
                    type="number"
                    value={productForm.price}
                  />
                </label>
                <label>
                  Emoji
                  <input
                    maxLength={16}
                    onChange={(event) => setProductForm({ ...productForm, emoji: event.target.value })}
                    required
                    value={productForm.emoji}
                  />
                </label>
                <label className="admin-ingredients-field">
                  Ingredientes
                  <textarea
                    onChange={(event) => setProductForm({ ...productForm, ingredients: event.target.value })}
                    rows={4}
                    value={productForm.ingredients}
                  />
                </label>
                <div className="admin-form-actions">
                  <button className="admin-primary-button" disabled={busy} type="submit">
                    {productForm.id ? 'Guardar cambios' : 'Crear producto'}
                  </button>
                  <button
                    className="admin-secondary-button"
                    onClick={() => setProductForm(null)}
                    type="button"
                  >
                    Cancelar
                  </button>
                </div>
              </form>
            )}
            <div className="admin-product-list">
              {menuProducts.map((product) => (
                <div className={`admin-product-row${product.available ? '' : ' unavailable'}`} key={product.id}>
                  <span className="admin-product-emoji" aria-hidden="true">{product.emoji}</span>
                  <span className="admin-product-name">
                    <strong>{product.name}</strong>
                    <small>{product.category} · {formatPrice(product.price)}{!product.available && ' · fuera del menú'}</small>
                  </span>
                  <button
                    className="admin-secondary-button"
                    onClick={() => setProductForm(productToForm(product))}
                    type="button"
                  >
                    Editar
                  </button>
                  <button
                    className={product.available ? 'admin-danger-button' : 'admin-secondary-button'}
                    disabled={busy}
                    onClick={() => setProductAvailability(product, !product.available)}
                    type="button"
                  >
                    {product.available ? 'Retirar' : 'Reactivar'}
                  </button>
                </div>
              ))}
            </div>
            {employeeMessage && <p className="admin-success" role="status">{employeeMessage}</p>}
          </details>
        )}

        {user.role === 'owner' && (
          <div className="admin-day-controls">
            <label>
              Ventas del día
              <input
                onChange={(event) => setSalesDate(event.target.value)}
                type="date"
                value={salesDate}
              />
            </label>
            <button
              className="admin-secondary-button"
              disabled={busy || salesDate !== argentinaDay()}
              onClick={resetDailyMetrics}
              type="button"
            >
              Reiniciar valores de hoy
            </button>
            <p className="admin-day-note">
              Reinicia solo los contadores; los pedidos pendientes y el registro completo de ventas se conservan.
            </p>
          </div>
        )}

        <section className={`admin-metrics${user.role === 'owner' ? '' : ' admin-metrics-staff'}`}>
          <div>
            <span>Pedidos pendientes{user.role === 'owner' ? ` · ${formatDay(salesDate)}` : ''}</span>
            <strong>{user.role === 'owner' ? dailyMetrics?.pendingCount ?? 0 : orders.length}</strong>
          </div>
          {user.role === 'owner' && (
            <>
              <div>
                <span>Entregados · día seleccionado</span>
                <strong>{dailyMetrics?.deliveredCount ?? 0}</strong>
              </div>
              <div>
                <span>Ventas entregadas · día seleccionado</span>
                <strong>{formatPrice(dailyMetrics?.deliveredTotal ?? 0)}</strong>
              </div>
            </>
          )}
        </section>

        {orders.length ? (
          <div className="admin-orders-list">
            {orders.map((order) => (
              <OrderCard
                busy={busyOrderId === order.id}
                key={order.id}
                onDelivered={markDelivered}
                order={order}
              />
            ))}
          </div>
        ) : (
          <div className="admin-empty">
            <span aria-hidden="true">✓</span>
            <h2>No hay pedidos pendientes</h2>
            <p>Los nuevos pedidos van a aparecer acá.</p>
          </div>
        )}

        {user.role === 'owner' && (
          <details className="admin-sales-section">
            <summary>
              <span>Registro de ventas</span>
              <span className="admin-sales-count">
                {sales.length} {sales.length === 1 ? 'venta' : 'ventas'}
              </span>
            </summary>
            {sales.length ? (
              Object.entries(salesByDay).map(([day, daySales]) => (
                <details className="admin-sales-day" key={day} open={day === salesDate}>
                  <summary>
                    <span>{formatDay(day)}</span>
                    <span>{daySales.length} {daySales.length === 1 ? 'venta' : 'ventas'} · {formatPrice(daySales.reduce((sum, sale) => sum + sale.totalAmount, 0))}</span>
                  </summary>
                  <div className="admin-orders-list">
                    {daySales.map((sale) => (
                      <article className="admin-order-card sale-card" key={sale.id}>
                        <header className="admin-order-card-header">
                          <div>
                            <span className="admin-order-number">Pedido #{sale.orderNumber}</span>
                            <time dateTime={sale.deliveredAt}>Entregado {formatDate(sale.deliveredAt)}</time>
                          </div>
                          <strong>{formatPrice(sale.totalAmount)}</strong>
                        </header>
                        <div className="admin-order-items">
                          {sale.items.map((item) => (
                            <section className="admin-order-item" key={item.id}>
                              <div className="admin-item-heading">
                                <strong>{item.quantity} × {item.productName}</strong>
                                <span>{formatPrice(item.unitPrice * item.quantity)}</span>
                              </div>
                              <IngredientChanges item={item} />
                            </section>
                          ))}
                        </div>
                      </article>
                    ))}
                  </div>
                </details>
              ))
            ) : (
              <div className="admin-sales-empty">
                Todavía no hay ventas entregadas.
              </div>
            )}
          </details>
        )}
      </div>
    </main>
  )
}

export default Admin
