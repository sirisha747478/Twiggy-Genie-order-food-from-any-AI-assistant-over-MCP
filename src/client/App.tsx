import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCopy,
  LogOut,
  MessageSquare,
  Package,
  RefreshCw,
  Search,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import {
  api,
  getStoredToken,
  setStoredToken,
  streamChat,
  type Cart,
  type DietaryPreference,
  type Dish,
  type Order,
  type OrderEvent,
  type OrderPreview,
  type Restaurant,
  type User,
} from './api.js';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const ALLERGENS = ['peanut', 'dairy', 'gluten', 'soy', 'shellfish', 'egg', 'tree_nut'];
const LIFECYCLE_STEPS: Order['status'][] = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tool_calls?: { tool: string; args?: unknown; duration_ms?: number; error?: string }[];
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(getStoredToken());
  const [authLoading, setAuthLoading] = useState(true);
  const [tab, setTab] = useState<'chat' | 'explore' | 'orders' | 'profile'>('chat');

  // Auth form state
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('demo@twiggy.in');
  const [password, setPassword] = useState('Password123!');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [address, setAddress] = useState('100 Feet Road, Indiranagar');
  const [diet, setDiet] = useState<DietaryPreference>('veg');
  const [authError, setAuthError] = useState<string | null>(null);

  // Cart & Preview state
  const [cart, setCart] = useState<Cart | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [highValueAck, setHighValueAck] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);
  const [cartSuccess, setCartSuccess] = useState<string | null>(null);

  // Chat state
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hi! I am **Twiggy Genie**. Tell me what you feel like eating — I will respect your dietary preferences, allergens, budget, and delivery time.',
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [liveTools, setLiveTools] = useState<{ tool: string; status: string }[]>([]);
  const [usualDish, setUsualDish] = useState<{ dish_name: string; restaurant_name: string; price: number } | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Explore state
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selectedRest, setSelectedRest] = useState<Restaurant | null>(null);
  const [menuDishes, setMenuDishes] = useState<Dish[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [cuisineFilter, setCuisineFilter] = useState('');
  const [exploreLoading, setExploreLoading] = useState(false);

  // Orders state
  const [orders, setOrders] = useState<Order[]>([]);
  const [trackedOrder, setTrackedOrder] = useState<{ order: Order; events: OrderEvent[] } | null>(null);

  // Profile state
  const [profileForm, setProfileForm] = useState<{
    name: string;
    address: string;
    city: string;
    dietary_preference: DietaryPreference;
    allergens: string[];
    default_budget: number;
  } | null>(null);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  // Load session on mount
  useEffect(() => {
    if (!token) {
      setAuthLoading(false);
      return;
    }
    api
      .me()
      .then((res) => {
        setUser(res.user);
        setProfileForm({
          name: res.user.name,
          address: res.user.address,
          city: res.user.city,
          dietary_preference: res.user.dietary_preference,
          allergens: res.user.allergens,
          default_budget: res.user.default_budget,
        });
      })
      .catch(() => {
        setStoredToken(null);
        setToken(null);
      })
      .finally(() => setAuthLoading(false));
  }, [token]);

  useEffect(() => {
    if (!user) return;
    refreshCart();
    refreshOrders();
    api.getUsual().then((r) => setUsualDish(r.usual)).catch(() => {});
  }, [user]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, liveTools]);

  // Live SSE subscription for tracked order
  useEffect(() => {
    if (!trackedOrder || !token) return;
    const ord = trackedOrder.order;
    if (ord.status === 'DELIVERED' || ord.status === 'CANCELLED') return;

    const es = new EventSource(`/api/orders/${ord.id}/stream?token=${encodeURIComponent(token)}`);
    es.addEventListener('status', () => {
      api.trackOrder(ord.id).then((res) => {
        setTrackedOrder(res);
        setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
      }).catch(() => {});
    });
    return () => es.close();
  }, [trackedOrder?.order.id, trackedOrder?.order.status, token]);

  async function refreshCart() {
    try {
      const res = await api.getCart();
      setCart(res.cart);
    } catch {
      // ignore
    }
  }

  async function refreshOrders() {
    try {
      const res = await api.listOrders();
      setOrders(res.orders);
      if (res.orders.length > 0 && !trackedOrder) {
        const latest = await api.trackOrder(res.orders[0].id);
        setTrackedOrder(latest);
      }
    } catch {
      // ignore
    }
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    try {
      const res =
        authMode === 'login'
          ? await api.login(email, password)
          : await api.signup({ email, password, name, city, address, dietary_preference: diet });
      setStoredToken(res.token);
      setToken(res.token);
      setUser(res.user);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed');
    }
  }

  async function quickDemoLogin(demoEmail: string) {
    setAuthError(null);
    try {
      const res = await api.login(demoEmail, 'Password123!');
      setStoredToken(res.token);
      setToken(res.token);
      setUser(res.user);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Demo login failed');
    }
  }

  function handleLogout() {
    setStoredToken(null);
    setToken(null);
    setUser(null);
    setCart(null);
    setPreview(null);
    setOrders([]);
    setTrackedOrder(null);
  }

  async function sendChatMessage(textToSend?: string) {
    const text = (textToSend ?? chatInput).trim();
    if (!text || chatBusy) return;
    if (!textToSend) setChatInput('');

    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', content: text }]);
    setChatBusy(true);
    setLiveTools([]);
    setCartError(null);

    try {
      await streamChat(text, {
        onToolCall: (d) => {
          setLiveTools((prev) => [...prev, { tool: d.tool, status: 'running' }]);
        },
        onToolResult: (d) => {
          setLiveTools((prev) =>
            prev.map((t, idx) =>
              idx === prev.length - 1 && t.tool === d.tool ? { ...t, status: d.error ? 'error' : `${d.duration_ms}ms` } : t
            )
          );
        },
        onCartUpdate: (updatedCart) => {
          setCart(updatedCart);
          setPreview(null);
        },
        onDone: (data) => {
          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: 'assistant',
              content: data.reply,
              tool_calls: data.tool_calls,
            },
          ]);
          if (data.last_order_id) {
            refreshOrders();
            api.trackOrder(data.last_order_id).then(setTrackedOrder).catch(() => {});
          }
        },
        onError: (err) => {
          setMessages((prev) => [
            ...prev,
            { id: `e-${Date.now()}`, role: 'assistant', content: `Error: ${err}` },
          ]);
        },
      });
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: 'assistant', content: `Error: ${err instanceof Error ? err.message : 'Failed'}` },
      ]);
    } finally {
      setChatBusy(false);
      setLiveTools([]);
    }
  }

  async function loadRestaurants() {
    setExploreLoading(true);
    try {
      const res = await api.searchRestaurants({
        query: searchQuery || undefined,
        cuisine: cuisineFilter || undefined,
        limit: 24,
      });
      setRestaurants(res.restaurants);
    } finally {
      setExploreLoading(false);
    }
  }

  useEffect(() => {
    if (user && tab === 'explore') {
      loadRestaurants();
    }
  }, [user, tab]);

  async function openMenu(rest: Restaurant) {
    setSelectedRest(rest);
    const res = await api.getMenu(rest.id, false);
    setMenuDishes(res.dishes);
  }

  async function handleAddToCart(dishId: string) {
    setCartError(null);
    setCartSuccess(null);
    try {
      const updated = await api.addToCart(dishId, 1, false);
      setCart(updated.cart);
      setPreview(null);
      setCartSuccess('Added to cart!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cannot add item';
      if (msg.includes('another restaurant')) {
        if (window.confirm(`${msg}\n\nReplace your current cart with this restaurant?`)) {
          const updated = await api.addToCart(dishId, 1, true);
          setCart(updated.cart);
          setPreview(null);
        }
      } else {
        setCartError(msg);
      }
    }
  }

  async function handlePreviewOrder() {
    setCartError(null);
    setCartSuccess(null);
    setHighValueAck(false);
    try {
      const res = await api.previewOrder();
      setPreview(res.preview);
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Preview failed');
    }
  }

  async function handlePlaceOrder() {
    if (!preview) return;
    setCartError(null);
    try {
      const res = await api.placeOrder(
        preview.confirmation_id,
        preview.requires_high_value_confirmation ? highValueAck : undefined
      );
      setPreview(null);
      setHighValueAck(false);
      setCartSuccess(`Order ${res.order.id} placed!`);
      await refreshCart();
      await refreshOrders();
      const tr = await api.trackOrder(res.order.id);
      setTrackedOrder(tr);
      setTab('orders');
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Order placement failed');
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!profileForm) return;
    setProfileMsg(null);
    try {
      const res = await api.updateProfile(profileForm);
      setUser(res.user);
      setProfileMsg('Profile & dietary safety preferences saved.');
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : 'Update failed');
    }
  }

  if (authLoading) {
    return <div className="auth-wrapper">Loading Twiggy Genie...</div>;
  }

  if (!user) {
    return (
      <div className="auth-wrapper">
        <div className="auth-card">
          <div className="brand" style={{ marginBottom: '0.5rem', fontSize: '1.4rem' }}>
            <Sparkles size={24} /> Twiggy Genie
          </div>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginTop: 0, marginBottom: '1.25rem' }}>
            AI-powered food ordering with strict dietary, allergen, and confirmation guardrails.
          </p>

          {authError && <div className="alert alert-error">{authError}</div>}

          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
            <button
              type="button"
              className={`btn ${authMode === 'login' ? 'btn-primary' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setAuthMode('login')}
            >
              Login
            </button>
            <button
              type="button"
              className={`btn ${authMode === 'signup' ? 'btn-primary' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setAuthMode('signup')}
            >
              Sign Up
            </button>
          </div>

          <form onSubmit={handleAuthSubmit}>
            {authMode === 'signup' && (
              <div className="form-group">
                <label className="form-label">Full Name</label>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
            )}
            <div className="form-group">
              <label className="form-label">Email</label>
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="form-group">
              <label className="form-label">Password</label>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            {authMode === 'signup' && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                  <div className="form-group">
                    <label className="form-label">City</label>
                    <select className="select" value={city} onChange={(e) => setCity(e.target.value)}>
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Dietary Preference</label>
                    <select
                      className="select"
                      value={diet}
                      onChange={(e) => setDiet(e.target.value as DietaryPreference)}
                    >
                      <option value="veg">Veg</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-Veg</option>
                    </select>
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Delivery Address</label>
                  <input className="input" value={address} onChange={(e) => setAddress(e.target.value)} required />
                </div>
              </>
            )}

            <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: '0.35rem' }}>
              {authMode === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>

          <div style={{ marginTop: '1.25rem', borderTop: '1px solid var(--border)', paddingTop: '1rem' }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
              Quick Demo Accounts (Password: Password123!)
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              <button type="button" className="btn btn-sm" onClick={() => quickDemoLogin('demo@twiggy.in')}>
                Aarav (Bengaluru • Veg • No Peanut)
              </button>
              <button type="button" className="btn btn-sm" onClick={() => quickDemoLogin('jain@twiggy.in')}>
                Meera (Mumbai • Jain)
              </button>
              <button type="button" className="btn btn-sm" onClick={() => quickDemoLogin('nonveg@twiggy.in')}>
                Rohan (Chennai • Non-Veg • No Shellfish)
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <Sparkles size={20} />
          <span>Twiggy Genie</span>
          <span className="badge badge-primary">
            {user.city} • {user.dietary_preference.toUpperCase()}
          </span>
          {user.allergens.length > 0 && (
            <span className="badge badge-danger">No {user.allergens.join(', ')}</span>
          )}
        </div>

        <nav className="nav-tabs">
          <button className={`nav-btn ${tab === 'chat' ? 'active' : ''}`} onClick={() => setTab('chat')}>
            <MessageSquare size={16} /> Genie Chat
          </button>
          <button className={`nav-btn ${tab === 'explore' ? 'active' : ''}`} onClick={() => setTab('explore')}>
            <Store size={16} /> Restaurants
          </button>
          <button className={`nav-btn ${tab === 'orders' ? 'active' : ''}`} onClick={() => setTab('orders')}>
            <Package size={16} /> Orders ({orders.length})
          </button>
          <button className={`nav-btn ${tab === 'profile' ? 'active' : ''}`} onClick={() => setTab('profile')}>
            <UserIcon size={16} /> Profile & MCP
          </button>
          <button className="nav-btn" onClick={handleLogout} title="Sign Out">
            <LogOut size={16} />
          </button>
        </nav>
      </header>

      <main className="main-container">
        {(tab === 'chat' || tab === 'explore') && (
          <div className="grid-2col">
            {/* LEFT PANEL */}
            <div>
              {tab === 'chat' && (
                <div className="card chat-box">
                  <div className="card-header">
                    <span>Chat with Genie</span>
                    <button
                      className="btn btn-sm"
                      onClick={async () => {
                        await api.resetChat();
                        setMessages([
                          {
                            id: 'reset',
                            role: 'assistant',
                            content: 'Started a fresh conversation. What would you like to order?',
                          },
                        ]);
                      }}
                    >
                      <RefreshCw size={14} /> New Chat
                    </button>
                  </div>

                  <div className="chat-messages">
                    {messages.map((m) => (
                      <div key={m.id} className={`msg ${m.role === 'user' ? 'msg-user' : 'msg-assistant'}`}>
                        <div>{m.content}</div>
                        {m.tool_calls && m.tool_calls.length > 0 && (
                          <div className="tool-trace-list">
                            {m.tool_calls.map((tc, idx) => (
                              <span key={idx} className="tool-pill" title={JSON.stringify(tc.args)}>
                                {tc.error ? '❌' : '⚙️'} {tc.tool} ({tc.duration_ms}ms)
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                    {liveTools.length > 0 && (
                      <div className="msg msg-assistant">
                        <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>Running MCP tools...</div>
                        <div className="tool-trace-list">
                          {liveTools.map((lt, idx) => (
                            <span key={idx} className="tool-pill">
                              ⏳ {lt.tool}: {lt.status}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>

                  <div className="chip-row">
                    <button
                      className="chip"
                      onClick={() =>
                        sendChatMessage('Order vegetarian spicy food under 300, deliver within 30 minutes, no peanuts')
                      }
                    >
                      Spicy veg under ₹300
                    </button>
                    <button className="chip" onClick={() => sendChatMessage('Make it two')}>
                      Make it two
                    </button>
                    <button className="chip" onClick={() => sendChatMessage('Confirm')}>
                      Confirm order
                    </button>
                    {usualDish && (
                      <button className="chip" onClick={() => sendChatMessage('Order my usual')}>
                        Your usual ({usualDish.dish_name})
                      </button>
                    )}
                  </div>

                  <form
                    className="chat-input-bar"
                    onSubmit={(e) => {
                      e.preventDefault();
                      sendChatMessage();
                    }}
                  >
                    <input
                      className="input"
                      placeholder="Ask Genie to find food, edit your cart, or track an order..."
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      disabled={chatBusy}
                    />
                    <button type="submit" className="btn btn-primary" disabled={chatBusy || !chatInput.trim()}>
                      Send
                    </button>
                  </form>
                </div>
              )}

              {tab === 'explore' && (
                <div>
                  <div className="card" style={{ marginBottom: '1rem' }}>
                    <div className="card-body" style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                      <input
                        className="input"
                        style={{ flex: 2, minWidth: '180px' }}
                        placeholder="Search restaurants or dishes..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                      />
                      <select
                        className="select"
                        style={{ flex: 1, minWidth: '140px' }}
                        value={cuisineFilter}
                        onChange={(e) => setCuisineFilter(e.target.value)}
                      >
                        <option value="">All Cuisines</option>
                        {['South Indian', 'North Indian', 'Chinese', 'Biryani', 'Street Food', 'Healthy', 'Seafood', 'Desserts'].map(
                          (c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          )
                        )}
                      </select>
                      <button className="btn btn-primary" onClick={loadRestaurants} disabled={exploreLoading}>
                        <Search size={16} /> Search
                      </button>
                    </div>
                  </div>

                  {selectedRest ? (
                    <div className="card">
                      <div className="card-header">
                        <div>
                          <span>{selectedRest.name}</span>
                          <span className="badge" style={{ marginLeft: '0.5rem' }}>
                            {selectedRest.cuisine} • ~{selectedRest.estimated_eta_minutes}m
                          </span>
                        </div>
                        <button className="btn btn-sm" onClick={() => setSelectedRest(null)}>
                          Back to list
                        </button>
                      </div>
                      <div className="card-body">
                        <p style={{ marginTop: 0, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                          {selectedRest.description}
                        </p>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                          {menuDishes.map((d) => {
                            const blocked = !d.dietary_compatible || !d.allergen_safe;
                            return (
                              <div
                                key={d.id}
                                style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  padding: '0.75rem',
                                  border: '1px solid var(--border)',
                                  borderRadius: '8px',
                                  opacity: blocked ? 0.6 : 1,
                                }}
                              >
                                <div>
                                  <div style={{ fontWeight: 600 }}>
                                    {d.name}{' '}
                                    <span className={`badge badge-${d.veg_type}`}>{d.veg_type}</span>
                                    {d.jain_friendly && <span className="badge badge-jain" style={{ marginLeft: 4 }}>Jain</span>}
                                  </div>
                                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                                    ₹{d.price} • Spice {d.spice_level}/5 • ETA ~{d.estimated_eta_minutes}m • ★ {d.rating}
                                    {d.allergens.length > 0 && ` • Allergens: ${d.allergens.join(', ')}`}
                                  </div>
                                  {blocked && (
                                    <div style={{ fontSize: '0.78rem', color: 'var(--danger)', marginTop: 2 }}>
                                      <ShieldAlert size={12} style={{ verticalAlign: 'middle' }} />{' '}
                                      {d.allergen_warning || `Incompatible with ${user.dietary_preference} diet`}
                                    </div>
                                  )}
                                </div>
                                <button
                                  className="btn btn-sm btn-primary"
                                  disabled={blocked || !selectedRest.is_open}
                                  onClick={() => handleAddToCart(d.id)}
                                >
                                  Add
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rest-grid">
                      {restaurants.map((r) => (
                        <div key={r.id} className="card">
                          <div className="card-body">
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start' }}>
                              <strong style={{ fontSize: '1rem' }}>{r.name}</strong>
                              <span className="badge badge-primary">★ {r.rating}</span>
                            </div>
                            <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', margin: '0.25rem 0 0.5rem' }}>
                              {r.cuisine} • {r.distance_km} km • ~{r.estimated_eta_minutes} mins
                            </div>
                            <p style={{ fontSize: '0.84rem', margin: '0 0 0.85rem', color: 'var(--text-muted)' }}>
                              {r.description}
                            </p>
                            <button className="btn btn-sm" style={{ width: '100%' }} onClick={() => openMenu(r)}>
                              View Menu
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* RIGHT SIDEBAR: LIVE CART & ORDER PREVIEW */}
            <div className="card">
              <div className="card-header">
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <ShoppingBag size={18} /> Live Cart
                </span>
                {cart && cart.items.length > 0 && (
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={async () => {
                      const res = await api.clearCart();
                      setCart(res.cart);
                      setPreview(null);
                    }}
                  >
                    <Trash2 size={14} /> Clear
                  </button>
                )}
              </div>

              <div className="card-body">
                {cartError && <div className="alert alert-error">{cartError}</div>}
                {cartSuccess && <div className="alert alert-success">{cartSuccess}</div>}

                {!cart || cart.items.length === 0 ? (
                  <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '1.5rem 0' }}>
                    Your cart is empty. Ask Genie or browse restaurants to add dishes.
                  </div>
                ) : (
                  <>
                    <div style={{ fontWeight: 600, marginBottom: '0.65rem' }}>
                      {cart.restaurant_name}
                      {cart.estimated_eta_minutes && (
                        <span className="badge" style={{ marginLeft: '0.5rem' }}>
                          ~{cart.estimated_eta_minutes} mins
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginBottom: '1rem' }}>
                      {cart.items.map((item) => (
                        <div
                          key={item.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '0.5rem',
                            fontSize: '0.88rem',
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 500 }}>{item.dish_name}</div>
                            <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>₹{item.unit_price} each</div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            <button
                              className="btn btn-sm"
                              onClick={async () => {
                                const res = await api.updateCartItem(item.dish_id, item.quantity - 1);
                                setCart(res.cart);
                                setPreview(null);
                              }}
                            >
                              -
                            </button>
                            <span>{item.quantity}</span>
                            <button
                              className="btn btn-sm"
                              onClick={async () => {
                                const res = await api.updateCartItem(item.dish_id, item.quantity + 1);
                                setCart(res.cart);
                                setPreview(null);
                              }}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div style={{ borderTop: '1px solid var(--border)', paddingTop: '0.75rem', fontSize: '0.88rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Subtotal</span>
                        <span>₹{cart.subtotal}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)' }}>
                        <span>Delivery Fee</span>
                        <span>₹{cart.delivery_fee}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)' }}>
                        <span>Taxes (5%)</span>
                        <span>₹{cart.taxes}</span>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontWeight: 700,
                          fontSize: '1rem',
                          marginTop: '0.4rem',
                        }}
                      >
                        <span>Total</span>
                        <span>₹{cart.total}</span>
                      </div>
                    </div>

                    {!preview ? (
                      <button
                        className="btn btn-primary"
                        style={{ width: '100%', marginTop: '1rem' }}
                        onClick={handlePreviewOrder}
                      >
                        Preview Order & Generate Confirmation
                      </button>
                    ) : (
                      <div style={{ marginTop: '1rem', borderTop: '1px solid var(--border)', paddingTop: '0.85rem' }}>
                        <div className="alert alert-success" style={{ marginBottom: '0.6rem' }}>
                          <CheckCircle2 size={15} style={{ verticalAlign: 'middle' }} /> Preview ready!
                          <div style={{ fontSize: '0.75rem', marginTop: 2, fontFamily: 'monospace' }}>
                            ID: {preview.confirmation_id}
                          </div>
                        </div>

                        {preview.warnings.map((w, i) => (
                          <div key={i} className="alert alert-warning" style={{ marginBottom: '0.5rem' }}>
                            {w}
                          </div>
                        ))}

                        {preview.requires_high_value_confirmation && (
                          <label
                            style={{
                              display: 'flex',
                              gap: '0.5rem',
                              alignItems: 'center',
                              fontSize: '0.84rem',
                              marginBottom: '0.75rem',
                              cursor: 'pointer',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={highValueAck}
                              onChange={(e) => setHighValueAck(e.target.checked)}
                            />
                            I explicitly confirm this high-value order (&gt; ₹{preview.high_value_threshold}).
                          </label>
                        )}

                        <button
                          className="btn btn-primary"
                          style={{ width: '100%' }}
                          disabled={preview.requires_high_value_confirmation && !highValueAck}
                          onClick={handlePlaceOrder}
                        >
                          Confirm & Place Order (₹{preview.total})
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'orders' && (
          <div className="grid-2col">
            <div className="card">
              <div className="card-header">
                <span>Your Orders</span>
                <button className="btn btn-sm" onClick={refreshOrders}>
                  <RefreshCw size={14} /> Refresh
                </button>
              </div>
              <div className="card-body">
                {orders.length === 0 ? (
                  <p style={{ color: 'var(--text-muted)' }}>No orders placed yet.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    {orders.map((o) => (
                      <div
                        key={o.id}
                        style={{
                          padding: '0.85rem',
                          border: '1px solid var(--border)',
                          borderRadius: '8px',
                          cursor: 'pointer',
                          background: trackedOrder?.order.id === o.id ? 'var(--primary-soft)' : 'var(--surface)',
                        }}
                        onClick={async () => setTrackedOrder(await api.trackOrder(o.id))}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong>{o.id}</strong>
                          <span className="badge badge-primary">{o.status}</span>
                        </div>
                        <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: 2 }}>
                          {o.restaurant_name} • ₹{o.total} • {o.items.map((i) => `${i.dish_name} x${i.quantity}`).join(', ')}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-header">Live Order Tracking</div>
              <div className="card-body">
                {!trackedOrder ? (
                  <p style={{ color: 'var(--text-muted)' }}>Select an order to view its live lifecycle status.</p>
                ) : (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong>{trackedOrder.order.id}</strong>
                      <span className="badge badge-primary">{trackedOrder.order.status}</span>
                    </div>
                    <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: 4 }}>
                      {trackedOrder.order.restaurant_name} → {trackedOrder.order.delivery_address},{' '}
                      {trackedOrder.order.delivery_city}
                    </div>

                    {trackedOrder.order.status !== 'CANCELLED' && (
                      <div className="stepper">
                        {LIFECYCLE_STEPS.map((step, idx) => {
                          const currentIdx = LIFECYCLE_STEPS.indexOf(trackedOrder.order.status);
                          const cls = idx < currentIdx ? 'done' : idx === currentIdx ? 'current' : '';
                          return (
                            <div key={step} className={`step-item ${cls}`}>
                              {step.replace(/_/g, ' ')}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div style={{ marginTop: '0.75rem', fontSize: '0.84rem' }}>
                      <strong>Timeline</strong>
                      <ul style={{ paddingLeft: '1.1rem', marginTop: '0.35rem' }}>
                        {trackedOrder.events.map((ev) => (
                          <li key={ev.id} style={{ marginBottom: '0.3rem' }}>
                            <strong>{ev.status}</strong>: {ev.note}
                          </li>
                        ))}
                      </ul>
                    </div>

                    {['PLACED', 'ACCEPTED', 'PREPARING'].includes(trackedOrder.order.status) && (
                      <button
                        className="btn btn-danger"
                        style={{ width: '100%', marginTop: '0.75rem' }}
                        onClick={async () => {
                          const res = await api.cancelOrder(trackedOrder.order.id);
                          setTrackedOrder(res);
                          refreshOrders();
                        }}
                      >
                        Cancel Order
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'profile' && profileForm && (
          <div className="grid-2col">
            <div className="card">
              <div className="card-header">Profile & Dietary Safety Preferences</div>
              <div className="card-body">
                {profileMsg && <div className="alert alert-success">{profileMsg}</div>}
                <form onSubmit={handleSaveProfile}>
                  <div className="form-group">
                    <label className="form-label">Name</label>
                    <input
                      className="input"
                      value={profileForm.name}
                      onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                    />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                    <div className="form-group">
                      <label className="form-label">City</label>
                      <select
                        className="select"
                        value={profileForm.city}
                        onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })}
                      >
                        {CITIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Default Budget (₹)</label>
                      <input
                        className="input"
                        type="number"
                        value={profileForm.default_budget}
                        onChange={(e) => setProfileForm({ ...profileForm, default_budget: Number(e.target.value) })}
                      />
                    </div>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Delivery Address</label>
                    <input
                      className="input"
                      value={profileForm.address}
                      onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Dietary Preference</label>
                    <select
                      className="select"
                      value={profileForm.dietary_preference}
                      onChange={(e) =>
                        setProfileForm({ ...profileForm, dietary_preference: e.target.value as DietaryPreference })
                      }
                    >
                      <option value="veg">Veg</option>
                      <option value="jain">Jain (Strict jain_friendly)</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-Veg</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Declared Allergens (Blocked in Backend)</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem' }}>
                      {ALLERGENS.map((a) => {
                        const checked = profileForm.allergens.includes(a);
                        return (
                          <label key={a} style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.88rem' }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const next = e.target.checked
                                  ? [...profileForm.allergens, a]
                                  : profileForm.allergens.filter((x) => x !== a);
                                setProfileForm({ ...profileForm, allergens: next });
                              }}
                            />
                            {a}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                  <button type="submit" className="btn btn-primary">
                    Save Preferences
                  </button>
                </form>
              </div>
            </div>

            <div className="card">
              <div className="card-header">MCP Server Connection (Streamable HTTP)</div>
              <div className="card-body">
                <p style={{ marginTop: 0, fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                  Connect MCP Inspector or any Streamable HTTP MCP client using your personal Bearer token:
                </p>
                <div className="form-group">
                  <label className="form-label">MCP Endpoint URL</label>
                  <input className="input" readOnly value={import.meta.env.DEV ? `http://${window.location.hostname}:4000/mcp` : `${window.location.origin}/mcp`} />
                </div>
                <div className="form-group">
                  <label className="form-label">Your Bearer Token</label>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <input className="input" readOnly value={token || ''} />
                    <button
                      type="button"
                      className="btn"
                      onClick={() => token && navigator.clipboard.writeText(token)}
                    >
                      <ClipboardCopy size={15} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
