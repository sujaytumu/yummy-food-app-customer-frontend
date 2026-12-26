// import React, { useState, useEffect } from "react";
// import { API_URL } from "../api";
// import { useParams } from "react-router-dom";
// import TopBar from "./TopBar";

// const ProductMenu = () => {
//   const [products, setProducts] = useState([]);

//   const { firmId, firmName } = useParams();
    

//   const productHandler = async () => {
//     try {
//       const response = await fetch(`${API_URL}/product/${firmId}/products`);
//       const newProductData = await response.json();
//       setProducts(newProductData.products);
//     } catch (error) {
//       console.error("product failed to fetch", error);
//     }
//   };

//   useEffect(() => {
//     productHandler();
//   }, []);

//   return (
//     <>
//       <TopBar />
//       <section className="productSection">
//         <h3>{firmName}</h3>
//         {products.map((item) => {
//           return (
//             <div className="productBox">
//               <div>
//                 <div><strong>{item.productName}</strong></div>
//                 <div>₹{item.price}</div>
//                 <div>{item.description}</div>
//               </div>
//               <div className="productGroup">
//                 {/* <img src={`${API_URL}/uploads/${item.image}`} /> */}
//                 <img src={item.image} alt={item.productName} />
//                 <div className="addButton">ADD</div>
//               </div>
//             </div>
//           );
//         })}
//       </section>
//     </>
//   );
// };

// export default ProductMenu;



import React, { useState, useEffect } from "react";
import { API_URL } from "../api";
import { useParams } from "react-router-dom";
import TopBar from "./TopBar";
import { Link } from "react-router-dom";
import {
  loadCart, saveCart, saveOrder, downloadReceipt, viewReceipt, emailReceipt,
  fetchFirmRatings, loadAddresses, saveAddress, deleteAddress,
} from "../orderStore"; // NEW
import OrderTracker from "./OrderTracker"; // NEW
import { optimizeImage, imgFallback } from "../imageUrl"; // NEW
import { isNativeApp, openNativeCheckout, reportPaymentFailure } from "../nativeCheckout"; // NEW: Android app payments

// NEW: loads Razorpay Checkout script once
const loadRazorpay = () =>
  new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });

// NEW: price is stored as a String in DB and can look like "₹80", "80/-" or "1,200".
// Strip non-numeric chars before doing math so totals never become NaN.
const parsePrice = (raw) => {
  const n = parseFloat(String(raw ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

const ProductMenu = () => {
  const [products, setProducts] = useState([]);
  const [popularIds, setPopularIds] = useState([]); // dishes customers order most (from the server)
  const [menuLoading, setMenuLoading] = useState(true);

  // NEW: cart = { [productId]: qty }, checkout form + status
  const [cart, setCart] = useState({});
  // NEW: menu search + veg / non-veg filter
  const [search, setSearch] = useState("");
  const [foodType, setFoodType] = useState("all");
  const [showCheckout, setShowCheckout] = useState(false);
  const [customer, setCustomer] = useState({ name: "", phone: "", address: "", email: "" }); // UPDATED: email added
  const [emailMsg, setEmailMsg] = useState(""); // NEW: status of the receipt email
  const [emailBusy, setEmailBusy] = useState(false);
  // Ratings from delivered-order reviews, and the device-local address book
  const [ratings, setRatings] = useState({ ratings: {}, firm: { avg: 0, count: 0 } });
  const [addresses, setAddresses] = useState(loadAddresses);
  const [addrLabel, setAddrLabel] = useState("");
  const [saveAddr, setSaveAddr] = useState(true);
  const [paying, setPaying] = useState(false);
  const [isOpen, setIsOpen] = useState(true); // false when the vendor has closed the restaurant
  const [prepMin, setPrepMin] = useState(null); // usual kitchen time, shown as a small chip under the name
  const [note, setNote] = useState("");        // special instructions for the kitchen
  const [payConfig, setPayConfig] = useState({ testMode: false, blocked: false });
  const [promoInput, setPromoInput] = useState("");
  const [promo, setPromo] = useState(null); // { code, discount } once a code has been accepted by the server
  const [promoMsg, setPromoMsg] = useState("");
  const [promoBusy, setPromoBusy] = useState(false);
  const [paidMsg, setPaidMsg] = useState("");
  // NEW: shown after a successful payment (order summary + PDF receipt link)
  const [receipt, setReceipt] = useState(null);

  const { firmId, firmName } = useParams();

  const productHandler = async () => {
    try {
      const response = await fetch(`${API_URL}/product/${firmId}/products`);
      const newProductData = await response.json();
      setProducts(newProductData.products);
      setPopularIds(Array.isArray(newProductData.popular) ? newProductData.popular : []);
    } catch (error) {
      console.error("product failed to fetch", error);
    } finally {
      setMenuLoading(false);
    }
  };

  useEffect(() => {
    productHandler();
    fetchFirmRatings(firmId).then(setRatings);
  }, []);

  // NEW: cart helpers
  const addToCart = (id) => setCart((c) => ({ ...c, [id]: (c[id] || 0) + 1 }));
  const removeFromCart = (id) =>
    setCart((c) => {
      const next = { ...c };
      if (next[id] > 1) next[id] -= 1;
      else delete next[id];
      return next;
    });

  // NEW: keep the cart across refreshes (per restaurant)
  // Saving waits until this restaurant's cart has been loaded, otherwise the initial empty cart overwrites the saved one.
  const [cartLoadedFor, setCartLoadedFor] = useState(null);
  useEffect(() => {
    setCart(loadCart(firmId));
    setCartLoadedFor(firmId);
  }, [firmId]);
  useEffect(() => {
    if (cartLoadedFor !== firmId) return;
    saveCart(firmId, cart);
  }, [firmId, cart, cartLoadedFor]);

  const clearCart = () => setCart({});

  // Drop dishes that went out of stock since they were added to the cart
  useEffect(() => {
    const outIds = products.filter((p) => p.inStock === false).map((p) => p._id);
    if (outIds.some((id) => cart[id])) {
      setCart((c) => {
        const next = { ...c };
        outIds.forEach((id) => delete next[id]);
        return next;
      });
    }
  }, [products]); // eslint-disable-line react-hooks/exhaustive-deps

  // NEW: filtered menu
  const visibleProducts = products.filter((p) => {
    const matchesSearch = !search.trim() || String(p.productName).toLowerCase().includes(search.trim().toLowerCase());
    const cats = Array.isArray(p.category) ? p.category : [];
    const matchesType = foodType === "all" || cats.includes(foodType);
    return matchesSearch && matchesType;
  });

  // Vendors can mark a dish out of stock; those can never be in the cart (missing flag = in stock)
  const isOut = (p) => p.inStock === false;
  const cartItems = products.filter((p) => cart[p._id] && !isOut(p));
  const totalQty = cartItems.reduce((n, p) => n + cart[p._id], 0);
  const totalPrice = cartItems.reduce((n, p) => n + parsePrice(p.price) * cart[p._id], 0);
  useEffect(() => {
    fetch(`${API_URL}/firm/${firmId}/open`).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) { setIsOpen(d.isOpen); if (d.prepMinutes) setPrepMin(d.prepMinutes); } }).catch(() => {});
  }, [firmId]);

  // Ask the server whether payments are in test mode (so we can show the test card / UPI details)
  useEffect(() => {
    if (!showCheckout) return;
    fetch(`${API_URL}/payment/config`).then((r) => (r.ok ? r.json() : null)).then((c) => c && setPayConfig(c)).catch(() => {});
  }, [showCheckout]);

  const discount = promo ? promo.discount : 0;
  const payTotal = Math.round((totalPrice - discount) * 100) / 100;

  // A code is checked against one specific cart, so any cart change clears it.
  useEffect(() => {
    setPromo(null);
    setPromoMsg("");
  }, [totalPrice, firmId]);

  const applyPromo = async () => {
    const code = promoInput.trim();
    if (!code) return;
    setPromoBusy(true);
    setPromoMsg("");
    try {
      const res = await fetch(`${API_URL}/promo/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firmId, code, items: cartItems.map((p) => ({ productId: p._id, qty: cart[p._id] })) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not apply this code");
      setPromo({ code: data.code, discount: data.discount });
    } catch (e) {
      setPromo(null);
      setPromoMsg(e.message || "Could not apply this code");
    } finally {
      setPromoBusy(false);
    }
  };

  // NEW: Razorpay payment flow (create order -> open checkout -> verify on backend)
  const handlePayment = async (e) => {
    e.preventDefault();
    if (!customer.name || !customer.phone || !customer.address) {
      alert("Please fill name, phone and address");
      return;
    }
    // NEW: email is asked at checkout so the receipt PDF can be mailed
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(customer.email.trim())) {
      alert("Please enter a valid email address");
      return;
    }
    if (saveAddr) {
      setAddresses(
        saveAddress({
          label: addrLabel.trim() || "Saved address",
          name: customer.name, phone: customer.phone, email: customer.email.trim(), address: customer.address,
        })
      );
    }
    setPaying(true);
    try {
      // UPDATED: the Android app uses the native checkout, so it does not need the web script
      const loaded = isNativeApp() ? true : await loadRazorpay();
      if (!loaded) throw new Error("Could not load Razorpay. Check your internet.");

      const res = await fetch(`${API_URL}/payment/create-order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firmId,
          items: cartItems.map((p) => ({ productId: p._id, qty: cart[p._id] })),
          customer: { ...customer, email: customer.email.trim() },
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(promo ? { promoCode: promo.code } : {}),
        }),
      });
      const order = await res.json();
      if (!res.ok) throw new Error(order.error || "Could not create order");

      const rzpOptions = {
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        order_id: order.orderId,
        name: "YUMMY",
        description: `Order from ${firmName}`,
        prefill: { name: customer.name, contact: customer.phone },
        theme: { color: "#e15b64" },
        handler: async (response) => {
          try {
            const verifyRes = await fetch(`${API_URL}/payment/verify`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(response),
            });
            const verifyData = await verifyRes.json();
            if (!verifyRes.ok) throw new Error(verifyData.error || "Verification failed");
            // UPDATED: show a full success panel with the PDF receipt instead of a small toast
            const snapshot = {
              orderId: verifyData.orderId,
              paymentId: verifyData.paymentId || response.razorpay_payment_id,
              restaurant: firmName,
              firmId,
              items: cartItems.map((p) => ({ productId: p._id, name: p.productName, qty: cart[p._id], price: parsePrice(p.price) })),
              total: payTotal,
              paidVia: "",
              email: customer.email.trim(),
            };
            setEmailMsg(
              verifyData.emailSent
                ? `Receipt PDF emailed to ${verifyData.emailTo}`
                : `Could not email the receipt${verifyData.emailError ? ": " + verifyData.emailError : ""}. You can still download it below.`
            );
            setReceipt(snapshot);
            saveOrder(snapshot); // NEW: remember on this device for "My Orders"
            // best effort: fetch how it was paid (UPI/card/netbanking) for display
            fetch(`${API_URL}/payment/order/${snapshot.orderId}?pid=${snapshot.paymentId}`)
              .then((r) => (r.ok ? r.json() : null))
              .then((d) => {
                if (!d) return;
                const via = d.paymentDetail || d.paymentMethod || "";
                setReceipt((cur) => (cur ? { ...cur, paidVia: via } : cur));
                saveOrder({ ...snapshot, paidVia: via });
              })
              .catch(() => {});
            setCart({});
            setNote("");
            setShowCheckout(false);
          } catch (err) {
            alert(err.message);
          } finally {
            setPaying(false);
          }
        },
        modal: { ondismiss: () => setPaying(false) },
      };

      // NEW: demo test payment - the server simulated the order, so there is no Razorpay screen. Ask the server for the
      // "payment" (id + signature) and run the exact same success handler a real payment uses (verify, receipt, email).
      if (order.mock) {
        const mp = await fetch(`${API_URL}/payment/mock-pay`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ razorpay_order_id: order.orderId }),
        });
        const signed = await mp.json().catch(() => ({}));
        if (!mp.ok) throw new Error(signed.error || "Demo payment failed");
        await rzpOptions.handler(signed);
        return;
      }

      // Shared failure handler (website + app): shows Razorpay's own reason and reports it to the server log
      const onFailed = (e = {}) => {
        const detail = [e.reason, e.code, e.step].filter(Boolean).join(" / ");
        alert("Payment failed: " + (e.description || "Try again") + (detail ? "\n(" + detail + ")" : ""));
        console.error("[razorpay] payment.failed", e);
        reportPaymentFailure(order.orderId, e); // NEW
        setPaying(false);
      };

      if (isNativeApp()) {
        // NEW: Android app -> Razorpay's native checkout (web checkout cannot open bank/OTP pages inside an app WebView)
        const { handler, modal, ...nativeOptions } = rzpOptions;
        const result = await openNativeCheckout({ ...nativeOptions, prefill: { ...nativeOptions.prefill, email: customer.email.trim() } });
        if (result.ok) await handler(result.response);
        else if (result.cancelled) setPaying(false);
        else onFailed(result.error);
        return;
      }

      const rzp = new window.Razorpay(rzpOptions);
      rzp.on("payment.failed", (r) => onFailed(r.error || {}));
      rzp.open();
    } catch (err) {
      console.error(err);
      alert(err.message);
      setPaying(false);
    }
  };

  return (
    <>
      <TopBar />
      <section className="productSection menuPage">
        <h3>
          {firmName}
          {ratings.firm.count > 0 && (
            <span className="ratingTag"> ★ {ratings.firm.avg} ({ratings.firm.count})</span>
          )}
        </h3>
        <div className="menuMeta">
          <span className={`openChip ${isOpen ? "on" : "off"}`}>{isOpen ? "Open now" : "Closed"}</span>
          {prepMin && isOpen && <span className="metaChip">Ready in about {prepMin} min</span>}
        </div>
        {!isOpen && (
          <div className="closedBanner" role="status">
            <strong>Closed right now</strong> This restaurant is not taking orders at the moment. You can still look at the menu.
          </div>
        )}

        {/* NEW: search and veg / non-veg filter */}
        <div className="menuFilters">
          <input
            type="text"
            placeholder="Search dishes..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {["all", "veg", "non-veg"].map((t) => (
            <button
              key={t}
              type="button"
              className={foodType === t ? "filterBtn active" : "filterBtn"}
              onClick={() => setFoodType(t)}
            >
              {t === "all" ? "All" : t === "veg" ? "Veg" : "Non-veg"}
            </button>
          ))}
        </div>
        {menuLoading && [0, 1, 2, 3].map((i) => (
          <div className="menuSkeleton" key={i} aria-hidden="true">
            <div><div className="a skeleton" /><div className="b skeleton" /><div className="c skeleton" /></div>
            <div className="img skeleton" />
          </div>
        ))}
        {!menuLoading && products.length === 0 && <p className="emptyNote">This restaurant has not added any dishes yet.</p>}
        {products.length > 0 && visibleProducts.length === 0 && <p className="emptyNote">No dishes match your search. Try a different word or clear the filter.</p>}
        {visibleProducts.map((item, i) => (
          <div className={`productBox${isOut(item) ? " soldOut" : ""}`} key={item._id} style={{ "--i": Math.min(i, 8) }}>
            <div>
              <div>
                <strong>{item.productName}</strong>
              </div>
              {(popularIds.includes(item._id) || item.bestSeller === true || ratings.ratings[item._id]) && (
                <div className="dishTags">
                  {popularIds.includes(item._id) ? (
                    <span className="dishTag popularTag">Popular</span>
                  ) : item.bestSeller === true ? (
                    <span className="dishTag bestTag">Best seller</span>
                  ) : null}
                  {ratings.ratings[item._id] && (
                    <span className="ratingTag">★ {ratings.ratings[item._id].avg} ({ratings.ratings[item._id].count})</span>
                  )}
                </div>
              )}
              <div className="pPrice">₹{item.price}</div>
              <div className="pDesc">{item.description}</div>
            </div>
            <div className="productGroup">
              <img src={optimizeImage(item.image, 300)} alt={item.productName} loading="lazy" decoding="async" onError={imgFallback(item.image)} /> {/* ✅ Cloudinary URL, resized */}
              {/* UPDATED: ADD button now adds to cart, shows -/qty/+ once added */}
              {isOut(item) ? (
                <div className="addButton disabled" aria-disabled="true">Sold out</div>
              ) : cart[item._id] ? (
                <div className="addButton qtyControl" role="group" aria-label={`${item.productName} quantity`}>
                  <span role="button" tabIndex={0} aria-label="Remove one" onClick={() => removeFromCart(item._id)}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && removeFromCart(item._id)}>−</span>
                  <span key={cart[item._id]} aria-live="polite">{cart[item._id]}</span>
                  <span role="button" tabIndex={0} aria-label="Add one" onClick={() => addToCart(item._id)}
                    onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && addToCart(item._id)}>+</span>
                </div>
              ) : (
                <div className="addButton" role="button" tabIndex={0} onClick={() => addToCart(item._id)}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && addToCart(item._id)}>Add</div>
              )}
            </div>
          </div>
        ))}
      </section>

      {/* NEW: success message, cart bar and checkout form */}
      {paidMsg && <div className="paidMsg">{paidMsg}</div>}

      {/* NEW: order confirmation with downloadable PDF receipt */}
      {receipt && (
        <div className="checkoutOverlay">
          <div className="checkoutForm receiptBox">
            <h3>
              <svg className="tickDraw" width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="17" /><path d="M9.5 17.5l5 5 10-11" /></svg>
              Payment successful
            </h3>
            <div className="receiptMeta">Order #{String(receipt.orderId).slice(-8).toUpperCase()} · {receipt.restaurant}</div>
            {/* NEW: live delivery status */}
            <OrderTracker orderId={receipt.orderId} paymentId={receipt.paymentId} />
            <div className="receiptItems">
              {receipt.items.map((it, i) => (
                <div key={i} className="receiptRow">
                  <span>{it.name} × {it.qty}</span>
                  <span>₹{(it.price * it.qty).toFixed(2)}</span>
                </div>
              ))}
              <div className="receiptRow receiptTotal"><span>Total paid</span><span>₹{Number(receipt.total).toFixed(2)}</span></div>
            </div>
            <div className="receiptMeta">Payment ID: {receipt.paymentId}</div>
            <Link to={`/order/${receipt.orderId}?pid=${encodeURIComponent(receipt.paymentId)}`}>Track this order live</Link>
            {emailMsg && <div className="receiptMeta emailMsg">{emailMsg}</div>}
            {receipt.paidVia && <div className="receiptMeta">Paid via: {receipt.paidVia}</div>}
            <div className="checkoutBtns">
              <button type="button" onClick={() => setReceipt(null)}>Close</button>
              <button
                type="button"
                disabled={emailBusy}
                onClick={async () => {
                  const to = window.prompt("Send receipt PDF to which email?", receipt.email || customer.email || "");
                  if (!to) return;
                  setEmailBusy(true);
                  const r = await emailReceipt(receipt.orderId, receipt.paymentId, to.trim());
                  setEmailBusy(false);
                  setEmailMsg(r.ok ? `Receipt PDF emailed to ${r.to}` : `Could not email: ${r.error}`);
                }}
              >
                {emailBusy ? "Sending..." : "Email PDF"}
              </button>
              <button type="button" onClick={() => viewReceipt(receipt.orderId, receipt.paymentId)}>View PDF</button>
              <button
                type="button"
                className="receiptDownload"
                onClick={() => downloadReceipt(receipt.orderId, receipt.paymentId)}
              >
                Download PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {totalQty > 0 && !showCheckout && (
        <div className="cartBar">
          <span>
            <b key={totalQty}>{totalQty} item{totalQty === 1 ? "" : "s"}</b>
            <span style={{ fontWeight: 500, opacity: 0.8, fontSize: 14 }}>₹{totalPrice}</span>
          </span>
          <button className="cartClear" onClick={clearCart}>Clear</button>
          <button
            onClick={() => {
              setPaidMsg("");
              // prefill from the most recently used saved address if the form is still empty
              if (!customer.name && !customer.address && addresses[0]) {
                const a = addresses[0];
                setCustomer({ name: a.name || "", phone: a.phone || "", email: a.email || "", address: a.address || "" });
              }
              setShowCheckout(true);
            }}
            disabled={!isOpen}
            title={isOpen ? undefined : "This restaurant is closed right now"}
          >
            {isOpen ? "Checkout" : "Closed"}
          </button>
        </div>
      )}

      {showCheckout && (
        <div className="checkoutOverlay">
          <form className="checkoutForm" onSubmit={handlePayment}>
            <h3>Delivery details</h3>
            {addresses.length > 0 && (
              <div className="savedAddresses">
                <div className="receiptMeta">Saved addresses</div>
                {addresses.map((a) => (
                  <div className="savedAddr" key={a.id}>
                    <button
                      type="button"
                      onClick={() => setCustomer({ name: a.name || "", phone: a.phone || "", email: a.email || "", address: a.address || "" })}
                    >
                      <strong>{a.label}</strong> — {a.address}
                    </button>
                    <button type="button" aria-label={`Delete ${a.label}`} onClick={() => setAddresses(deleteAddress(a.id))}>✕</button>
                  </div>
                ))}
              </div>
            )}
            <div className="fieldRow">
              <input placeholder="Name" autoComplete="name" value={customer.name}
                onChange={(e) => setCustomer({ ...customer, name: e.target.value })} />
              <input placeholder="Phone" type="tel" inputMode="tel" autoComplete="tel" value={customer.phone}
                onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} />
            </div>
            <input type="email" placeholder="Email (we send your receipt here)" autoComplete="email" value={customer.email}
              onChange={(e) => setCustomer({ ...customer, email: e.target.value })} />
            <textarea placeholder="Address" value={customer.address}
              onChange={(e) => setCustomer({ ...customer, address: e.target.value })} />
            <textarea
              className="noteBox"
              placeholder="Special instructions (optional), e.g. less spicy, no onion"
              value={note}
              maxLength={200}
              rows={2}
              onChange={(e) => setNote(e.target.value)}
            />
            <label className="saveAddrRow">
              <input type="checkbox" checked={saveAddr} onChange={(e) => setSaveAddr(e.target.checked)} /> Save this address for next time
            </label>
            {saveAddr && (
              <input placeholder="Label (e.g. Home, Work)" value={addrLabel} maxLength={20} onChange={(e) => setAddrLabel(e.target.value)} />
            )}
            <div className="promoRow">
              <input
                type="text"
                placeholder="Promo code"
                aria-label="Promo code"
                value={promoInput}
                onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                disabled={paying || !!promo}
                maxLength={16}
              />
              {promo ? (
                <button type="button" onClick={() => { setPromo(null); setPromoInput(""); }} disabled={paying}>Remove</button>
              ) : (
                <button type="button" onClick={applyPromo} disabled={paying || promoBusy || !promoInput.trim()}>
                  {promoBusy ? "Checking..." : "Apply"}
                </button>
              )}
            </div>
            {promoMsg && <div className="promoMsg promoErr" role="alert">{promoMsg}</div>}
            {promo && <div className="promoMsg promoOk">Code {promo.code} applied. You save ₹{promo.discount}.</div>}
            <div className="orderSummary" aria-label="Order summary">
              <div><span>Subtotal</span><span>₹{totalPrice}</span></div>
              {promo && <div className="saving"><span>Discount ({promo.code})</span><span>− ₹{promo.discount}</span></div>}
              <div className="grand"><span>Total to pay</span><span>₹{payTotal}</span></div>
            </div>
            {payConfig.blocked && <div className="promoMsg promoErr" role="alert">Payments are switched off until the server uses Razorpay test keys.</div>}
            {(payConfig.mock || payConfig.testMode) && (
              <details className="testPay">
                <summary>
                  <span className="testPill">{payConfig.mock ? "Demo payment" : "Test mode"}</span>
                  <span>No real money is charged</span>
                </summary>
                {payConfig.mock ? (
                  <p>Tap Pay and the payment is simulated as successful. No card needed.</p>
                ) : (
                  <ul>
                    <li>Card <b>4111 1111 1111 1111</b>, any future date, any CVV, OTP 1234</li>
                    <li>UPI <b>success@razorpay</b> (or <b>failure@razorpay</b> to see a failed payment)</li>
                    <li>Netbanking: pick any bank, then tap Success</li>
                  </ul>
                )}
              </details>
            )}
            <div className="checkoutBtns">
              <button type="button" onClick={() => setShowCheckout(false)} disabled={paying}>Back</button>
              <button type="submit" disabled={paying}>{paying ? "Please wait..." : `Pay ₹${payTotal}`}</button>
            </div>
            {!payConfig.mock && <div className="payFoot">UPI · Netbanking · Indian cards · Secured by Razorpay</div>}
          </form>
        </div>
      )}
    </>
  );
};

export default ProductMenu;

