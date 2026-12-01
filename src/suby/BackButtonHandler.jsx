import { useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";

// NEW: Android hardware back button inside the APK.
// Without this the app simply closed. Now: close an open pop-up -> go back one screen -> on the home screen
// ask for a second press before exiting.
const showToast = (text) => {
  const old = document.querySelector(".backToast");
  if (old) old.remove();
  const el = document.createElement("div");
  el.className = "backToast";
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1800);
};

const BackButtonHandler = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const pathRef = useRef(location.pathname);
  const lastBackRef = useRef(0);
  pathRef.current = location.pathname;

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;

    const onBack = () => {
      // 1) a pop-up (checkout form / payment success) is open: its first button is Back/Close
      const overlayClose = document.querySelector(".checkoutOverlay .checkoutBtns button:first-child");
      if (overlayClose) {
        if (!overlayClose.disabled) overlayClose.click(); // disabled = payment in progress, so ignore back
        return;
      }
      // 2) go back exactly one screen (react-router keeps its position in history.state.idx)
      const idx = window.history.state && typeof window.history.state.idx === "number" ? window.history.state.idx : 0;
      if (idx > 0) {
        navigate(-1);
        return;
      }
      // 2b) opened straight onto an inner screen with nothing behind it: go to the home screen
      if (pathRef.current !== "/") {
        navigate("/", { replace: true });
        return;
      }
      // 3) home screen: press back twice to exit, so it can't close by accident
      const now = Date.now();
      if (now - lastBackRef.current < 2000) {
        CapApp.exitApp();
      } else {
        lastBackRef.current = now;
        showToast("Press back again to exit");
      }
    };

    let removed = false;
    let handle = null;
    // Promise.resolve(): addListener returns a Promise in current Capacitor versions but not in older ones
    Promise.resolve(CapApp.addListener("backButton", onBack))
      .then((h) => {
        if (removed) h?.remove?.();
        else handle = h;
      })
      .catch(() => {});

    return () => {
      removed = true;
      handle?.remove?.();
    };
  }, [navigate]);

  return null;
};

export default BackButtonHandler;
