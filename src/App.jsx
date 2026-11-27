import { useEffect, useMemo, useState } from 'react'
import Admin from './Admin'
import { apiRequest } from './api'
import ThemeToggle from './ThemeToggle'
import './App.css'

const formatPrice = (price) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(price)

const qrSize = 25
const qrCells = Array.from({ length: qrSize }, (_, row) =>
  Array.from({ length: qrSize }, (_, column) => {
    const finderStarts = [
      [0, 0],
      [0, qrSize - 7],
      [qrSize - 7, 0],
    ]
    const finder = finderStarts.find(
      ([startRow, startColumn]) =>
        row >= startRow &&
        row < startRow + 7 &&
        column >= startColumn &&
        column < startColumn + 7,
    )

    if (finder) {
      const localRow = row - finder[0]
      const localColumn = column - finder[1]
      const edge =
        localRow === 0 || localRow === 6 || localColumn === 0 || localColumn === 6
      const center =
        localRow >= 2 && localRow <= 4 && localColumn >= 2 && localColumn <= 4
      return edge || center
    }

    return (row * 17 + column * 31 + row * column * 7) % 11 < 5
  }),
)

function DemoQr() {
  return (
    <svg
      aria-label="Código QR ilustrativo de prueba, sin destino"
      className="demo-qr"
      role="img"
      viewBox={`-1 -1 ${qrSize + 2} ${qrSize + 2}`}
    >
      <rect x="-1" y="-1" width={qrSize + 2} height={qrSize + 2} fill="#fff" />
      {qrCells.flatMap((row, rowIndex) =>
        row.map((isDark, columnIndex) =>
          isDark ? (
            <rect
              fill="#292721"
              height="1"
              key={`${rowIndex}-${columnIndex}`}
              width="1"
              x={columnIndex}
              y={rowIndex}
            />
          ) : null,
        ),
      )}
    </svg>
  )
}

function App() {
  if (window.location.pathname.startsWith('/admin')) {
    return <Admin />
  }
  return <Menu />
}

function Menu() {
  const [products, setProducts] = useState([])
  const [menuLoading, setMenuLoading] = useState(true)
  const [menuError, setMenuError] = useState('')
  const [category, setCategory] = useState('Todo')
  const [customizing, setCustomizing] = useState({
    id: '',
    name: '',
    price: 0,
    ingredients: [],
  })
  const [modalOpen, setModalOpen] = useState(false)
  const [selectedIngredients, setSelectedIngredients] = useState([])
  const [cart, setCart] = useState([])
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [paymentMethod, setPaymentMethod] = useState('alias')
  const [paymentDone, setPaymentDone] = useState(false)
  const [paymentAmount, setPaymentAmount] = useState(0)
  const [createdOrderNumber, setCreatedOrderNumber] = useState('')
  const [paymentError, setPaymentError] = useState('')
  const [paymentSubmitting, setPaymentSubmitting] = useState(false)
  const [aliasCopied, setAliasCopied] = useState(false)
  const [copyError, setCopyError] = useState('')

  useEffect(() => {
    let active = true
    apiRequest('/api/menu')
      .then(({ products: menuProducts }) => {
        if (active) setProducts(menuProducts)
      })
      .catch((error) => {
        if (active) setMenuError(error.message)
      })
      .finally(() => {
        if (active) setMenuLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const visibleProducts = useMemo(
    () =>
      category === 'Todo'
        ? products
        : products.filter((product) => product.category === category),
    [category, products],
  )
  const categories = useMemo(
    () => ['Todo', ...new Set(products.map((product) => product.category))],
    [products],
  )

  const cartCount = cart.reduce((total, item) => total + item.quantity, 0)
  const cartTotal = cart.reduce(
    (total, item) => total + item.unitPrice * item.quantity,
    0,
  )

  const openCustomizer = (product) => {
    setCustomizing(product)
    setModalOpen(true)
    setSelectedIngredients(
      product.ingredients
        .filter((ingredient) => ingredient.included)
        .map((ingredient) => ingredient.id),
    )
  }

  const toggleIngredient = (ingredientId) => {
    setSelectedIngredients((current) =>
      current.includes(ingredientId)
        ? current.filter((id) => id !== ingredientId)
        : [...current, ingredientId],
    )
  }

  const addToCart = () => {
    const ingredientNames = customizing.ingredients
      .filter((ingredient) => selectedIngredients.includes(ingredient.id))
      .map((ingredient) => ingredient.name)
    const extraPrice = customizing.ingredients.reduce(
      (total, ingredient) =>
        total +
        (selectedIngredients.includes(ingredient.id) && !ingredient.included
          ? ingredient.price
          : 0),
      0,
    )
    const unitPrice = customizing.price + extraPrice
    const key = `${customizing.id}-${[...selectedIngredients].sort().join(',')}`
    const addedIngredients = customizing.ingredients
      .filter(
        (ingredient) =>
          selectedIngredients.includes(ingredient.id) && !ingredient.included,
      )
      .map((ingredient) => ingredient.name)
    const removedIngredients = customizing.ingredients
      .filter(
        (ingredient) =>
          ingredient.included && !selectedIngredients.includes(ingredient.id),
      )
      .map((ingredient) => ingredient.name)

    setCart((current) => {
      const matchingItem = current.find((item) => item.key === key)
      if (matchingItem) {
        return current.map((item) =>
          item.key === key ? { ...item, quantity: item.quantity + 1 } : item,
        )
      }

      return [
        ...current,
        {
          key,
          productId: customizing.id,
          name: customizing.name,
          ingredientIds: selectedIngredients,
          ingredients: ingredientNames,
          addedIngredients,
          removedIngredients,
          unitPrice,
          quantity: 1,
        },
      ]
    })
    setModalOpen(false)
  }

  const changeQuantity = (key, change) => {
    setCart((current) =>
      current
        .map((item) =>
          item.key === key
            ? { ...item, quantity: item.quantity + change }
            : item,
        )
        .filter((item) => item.quantity > 0),
    )
  }

  const startPayment = () => {
    setPaymentAmount(cartTotal)
    setPaymentMethod('alias')
    setPaymentDone(false)
    setCreatedOrderNumber('')
    setPaymentError('')
    setAliasCopied(false)
    setCopyError('')
    setPaymentOpen(true)
  }

  const copyAlias = async () => {
    try {
      await navigator.clipboard.writeText('bocado.demo.mp')
      setAliasCopied(true)
      setCopyError('')
    } catch {
      setCopyError('No se pudo copiar automáticamente. Podés copiar el alias manualmente.')
    }
  }

  const simulatePayment = async () => {
    setPaymentSubmitting(true)
    setPaymentError('')
    try {
      const order = await apiRequest('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          paymentMethod,
          items: cart.map((item) => ({
            productId: item.productId,
            ingredientIds: item.ingredientIds,
            quantity: item.quantity,
          })),
        }),
      })
      setPaymentAmount(order.totalAmount)
      setCreatedOrderNumber(order.orderNumber)
      setPaymentDone(true)
      setCart([])
    } catch (error) {
      setPaymentError(error.message)
    } finally {
      setPaymentSubmitting(false)
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Bocado, inicio">
          <span className="brand-mark">b</span>
          <span>bocado<span className="brand-dot">.</span></span>
        </a>
        <div className="topbar-note"><span className="status-dot" /> Hecho en el momento</div>
        <a className="staff-link" href="/admin">Personal del local</a>
        <ThemeToggle />
        <a className="cart-shortcut" href="#pedido">
          Mi pedido <span>{cartCount}</span>
        </a>
      </header>

      <main className="page-layout">
        <section className="menu-section" aria-label="Menú">
          <div className="welcome">
            <p className="eyebrow">BUENO, SIMPLE Y A TU MANERA</p>
            <h1>¿Qué se te antoja?</h1>
            <p>Elegí tus favoritos y armá el pedido como más te gusta.</p>
          </div>

          <nav className="category-list" aria-label="Categorías del menú">
            {categories.map((item) => (
              <button
                className={`category-button${category === item ? ' active' : ''}`}
                key={item}
                onClick={() => setCategory(item)}
                type="button"
              >
                {item}
              </button>
            ))}
          </nav>

          {menuLoading ? (
            <p className="menu-feedback">Cargando menú…</p>
          ) : menuError ? (
            <div className="menu-feedback menu-error" role="alert">
              <p>No se pudo cargar el menú: {menuError}</p>
              <button onClick={() => window.location.reload()} type="button">
                Reintentar
              </button>
            </div>
          ) : (
            <>
              <div className="section-heading">
                <h2>{category === 'Todo' ? 'El menú' : category}</h2>
                <span>{visibleProducts.length} opciones</span>
              </div>

              <div className="product-grid">
                {visibleProducts.map((product) => (
                  <article className="product-card" key={product.id}>
                    <div className={`product-illustration illustration-${product.id}`}>
                      <span aria-hidden="true">{product.emoji}</span>
                      {product.id === 'doble' && <span className="popular-tag">Favorita</span>}
                    </div>
                    <div className="product-info">
                      <div className="product-title-row">
                        <h3>{product.name}</h3>
                        <strong>{formatPrice(product.price)}</strong>
                      </div>
                      <p>{product.description}</p>
                      <button
                        className="customize-button"
                        onClick={() => openCustomizer(product)}
                        type="button"
                      >
                        Personalizar <span aria-hidden="true">+</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>

        <aside className="order-panel" id="pedido">
          <div className="order-heading">
            <div>
              <p className="eyebrow">TU SELECCIÓN</p>
              <h2>Mi pedido <span>{cartCount}</span></h2>
            </div>
            <span className="bag-icon" aria-hidden="true">▱</span>
          </div>

          {cart.length === 0 ? (
            <div className="empty-cart">
              <span aria-hidden="true">🥡</span>
              <h3>Tu pedido está vacío</h3>
              <p>Sumá algo rico desde el menú.</p>
            </div>
          ) : (
            <>
              <div className="cart-items">
                {cart.map((item) => (
                  <div className="cart-item" key={item.key}>
                    <div className="cart-item-info">
                      <strong>{item.name}</strong>
                      <span>
                        {item.ingredients.length
                          ? item.ingredients.join(', ')
                          : 'Sin personalizaciones'}
                      </span>
                      <b>{formatPrice(item.unitPrice * item.quantity)}</b>
                    </div>
                    <div className="quantity-control" aria-label={`Cantidad de ${item.name}`}>
                      <button
                        aria-label={`Quitar una unidad de ${item.name}`}
                        onClick={() => changeQuantity(item.key, -1)}
                        type="button"
                      >−</button>
                      <span>{item.quantity}</span>
                      <button
                        aria-label={`Agregar una unidad de ${item.name}`}
                        onClick={() => changeQuantity(item.key, 1)}
                        type="button"
                      >+</button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="order-total">
                <span>Total</span>
                <strong>{formatPrice(cartTotal)}</strong>
              </div>
              <button
                className="checkout-button"
                onClick={startPayment}
                type="button"
              >
                Continuar al pago <span aria-hidden="true">→</span>
              </button>
              <p className="checkout-note">Simulación: no se realiza ningún cobro.</p>
            </>
          )}
          <div className="order-footer"><span>✳</span> Gracias por elegir bocado</div>
        </aside>
      </main>

      {modalOpen && (
        <div
          className="modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setModalOpen(false)
          }}
        >
          <section
            aria-labelledby="customize-title"
            aria-modal="true"
            className="customize-modal"
            role="dialog"
          >
            <button
              aria-label="Cerrar personalización"
              className="modal-close"
              onClick={() => setModalOpen(false)}
              type="button"
            >×</button>
            <p className="eyebrow">A TU GUSTO</p>
            <h2 id="customize-title">Personalizá tu {customizing.name}</h2>
            <p className="modal-description">Sacá lo que no quieras o agregá algo extra.</p>
            {customizing.ingredients.length > 0 ? (
              <div className="ingredient-list">
                {customizing.ingredients.map((ingredient) => {
                  const checked = selectedIngredients.includes(ingredient.id)
                  return (
                    <label className="ingredient-option" key={ingredient.id}>
                      <span className={`custom-checkbox${checked ? ' checked' : ''}`}>
                        {checked && '✓'}
                      </span>
                      <input
                        checked={checked}
                        onChange={() => toggleIngredient(ingredient.id)}
                        type="checkbox"
                      />
                      <span>{ingredient.name}</span>
                      {!ingredient.included && (
                        <small>+ {formatPrice(ingredient.price)}</small>
                      )}
                    </label>
                  )
                })}
              </div>
            ) : (
              <p className="no-ingredients">Este producto no tiene ingredientes para modificar.</p>
            )}
            <div className="modal-footer">
              <span>Precio <strong>{formatPrice(
                customizing.price +
                  customizing.ingredients.reduce(
                    (total, ingredient) =>
                      total +
                      (selectedIngredients.includes(ingredient.id) && !ingredient.included
                        ? ingredient.price
                        : 0),
                    0,
                  ),
              )}</strong></span>
              <button className="checkout-button" onClick={addToCart} type="button">
                Agregar al pedido <span aria-hidden="true">→</span>
              </button>
            </div>
          </section>
        </div>
      )}

      {paymentOpen && (
        <div
          className="modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setPaymentOpen(false)
          }}
        >
          <section
            aria-labelledby="payment-title"
            aria-modal="true"
            className="customize-modal payment-modal"
            role="dialog"
          >
            <button
              aria-label="Cerrar pago de prueba"
              className="modal-close"
              onClick={() => setPaymentOpen(false)}
              type="button"
            >×</button>
            {paymentDone ? (
              <div className="payment-success">
                <span aria-hidden="true">✓</span>
                <p className="eyebrow">PEDIDO #{createdOrderNumber} RECIBIDO</p>
                <h2 id="payment-title">¡Pedido enviado al local!</h2>
                <p>El pago fue simulado. No se realizó ningún cobro real.</p>
                <strong>{formatPrice(paymentAmount)}</strong>
                <button
                  className="checkout-button"
                  onClick={() => setPaymentOpen(false)}
                  type="button"
                >
                  Volver al menú
                </button>
              </div>
            ) : (
              <>
                <p className="eyebrow">PAGO DE PRUEBA</p>
                <h2 id="payment-title">Elegí cómo pagar</h2>
                <div className="payment-amount">
                  <span>Total a pagar</span>
                  <strong>{formatPrice(paymentAmount)}</strong>
                </div>
                <div className="payment-methods" aria-label="Método de pago">
                  <button
                    aria-pressed={paymentMethod === 'alias'}
                    className={paymentMethod === 'alias' ? 'selected' : ''}
                    onClick={() => setPaymentMethod('alias')}
                    type="button"
                  >
                    Transferencia
                  </button>
                  <button
                    aria-pressed={paymentMethod === 'qr'}
                    className={paymentMethod === 'qr' ? 'selected' : ''}
                    onClick={() => setPaymentMethod('qr')}
                    type="button"
                  >
                    Código QR
                  </button>
                </div>
                {paymentMethod === 'alias' ? (
                  <div className="alias-payment">
                    <p>Alias de prueba</p>
                    <div className="alias-box">
                      <strong>bocado.demo.mp</strong>
                      <button onClick={copyAlias} type="button">
                        {aliasCopied ? 'Copiado' : 'Copiar'}
                      </button>
                    </div>
                    <small>Este alias es ficticio y no recibe dinero.</small>
                    {copyError && <p className="copy-error" role="status">{copyError}</p>}
                  </div>
                ) : (
                  <div className="qr-payment">
                    <DemoQr />
                    <strong>QR de prueba</strong>
                    <p>No es escaneable ni dirige a una billetera.</p>
                  </div>
                )}
                <div className="payment-warning">
                  Modo demostración · No se conecta a un banco ni procesa pagos reales.
                </div>
                {paymentError && (
                  <p className="payment-error" role="alert">{paymentError}</p>
                )}
                <button
                  className="checkout-button"
                  onClick={simulatePayment}
                  disabled={paymentSubmitting}
                  type="button"
                >
                  {paymentSubmitting ? 'Enviando pedido…' : 'Simular pago y enviar pedido'}
                  {!paymentSubmitting && <span aria-hidden="true">→</span>}
                </button>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  )
}

export default App
