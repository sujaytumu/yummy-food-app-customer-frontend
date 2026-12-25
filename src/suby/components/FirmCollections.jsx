import React, { useState, useEffect } from "react";
import { API_URL } from "../api";
import { Link } from "react-router-dom";
import { FaHeart, FaRegHeart } from "react-icons/fa";
import { loadFavorites, toggleFavorite } from "../orderStore";
import { optimizeImage, imgFallback } from "../imageUrl"; // NEW

const FILTERS = [
  { label: "All", region: "All", key: "all" },
  { label: "South-Indian", region: "South-Indian", key: "south-indian" },
  { label: "North-Indian", region: "North-Indian", key: "north-indian" },
  { label: "Chinese", region: "Chinese", key: "chinese" },
  { label: "Bakery", region: "Bakery", key: "bakery" },
];

const FirmCollections = () => {
  const [firmData, setFirmData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedRegion, setSelectedRegion] = useState("All");
  const [activeCategory, setActiveCategory] = useState("all");
  const [favorites, setFavorites] = useState(loadFavorites); // device-local
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [query, setQuery] = useState("");
  const [popId, setPopId] = useState(""); // heart that was just toggled (plays the pop animation)

  useEffect(() => {
    (async () => {
      try {
        const response = await fetch(`${API_URL}/vendor/all-vendors`);
        const data = await response.json();
        setFirmData(data.vendors || []);
      } catch (error) {
        console.error("firm data not fetched", error);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const filterHandler = (region, key) => {
    setSelectedRegion(region);
    setActiveCategory(key);
  };

  const firms = firmData
    .flatMap((v) => v.firm || [])
    .filter(
      (item) =>
        (selectedRegion === "All" || (item.region || []).map((r) => r.toLowerCase()).includes(selectedRegion.toLowerCase())) &&
        (!onlyFavorites || favorites.includes(item._id)) &&
        (!query.trim() ||
          [item.firmName, item.area, ...(item.region || [])].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
    );

  return (
    <>
      <h3 className="firmHeading">Restaurants with online food delivery in Hyderabad</h3>
      <input
        type="search"
        className="firmSearch"
        placeholder="Search restaurants, cuisines or areas"
        aria-label="Search restaurants"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="filterButtons" role="group" aria-label="Filter restaurants">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={activeCategory === f.key}
            onClick={() => filterHandler(f.region, f.key)}
            className={activeCategory === f.key ? "activeButton" : ""}
          >
            {f.label}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={onlyFavorites}
          onClick={() => setOnlyFavorites((v) => !v)}
          className={`favFilter${onlyFavorites ? " activeButton" : ""}`}
        >
          <FaHeart aria-hidden="true" /> Favorites ({favorites.length})
        </button>
      </div>
      <section className="firmSection" aria-busy={loading}>
        {loading &&
          [0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="firmCardSkeleton">
              <div className="a skeleton" />
              <div className="b skeleton" />
              <div className="c skeleton" />
            </div>
          ))}
        {firms.map((item, i) => {
          const fav = favorites.includes(item._id);
          return (
            <Link to={`/products/${item._id}/${item.firmName}`} className={`link${item.isOpen === false ? " firmClosed" : ""}`} key={item._id} style={{ "--i": Math.min(i, 8) }}>
              <div className="zoomEffect">
                <div className="firmGroupBox">
                  <div className="firmGroup">
                    <img src={optimizeImage(item.image, 600)} alt={item.firmName} loading="lazy" decoding="async" onError={imgFallback(item.image)} />
                    <div className="firmOffer">{item.offer}</div>
                    {item.isOpen === false && <div className="closedTag">Closed</div>}
                    <button
                      type="button"
                      className={`favBtn${fav ? " active" : ""}${popId === item._id ? " pop" : ""}`}
                      aria-label={fav ? `Remove ${item.firmName} from favorites` : `Add ${item.firmName} to favorites`}
                      aria-pressed={fav}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setFavorites(toggleFavorite(item._id));
                        setPopId(item._id);
                      }}
                    >
                      {fav ? <FaHeart /> : <FaRegHeart />}
                    </button>
                  </div>
                  <div className="firmDetails">
                    <strong>{item.firmName}</strong>
                    <div className="firmArea cuisineLine">{(item.region || []).map((r) => r.replace(/(^|-)([a-z])/g, (m, d, c) => d + c.toUpperCase())).join(", ")}</div>
                    {item.area && <div className="firmArea areaLine">{item.area}</div>}
                  </div>
                </div>
              </div>
            </Link>
          );
        })}
        {!loading && firms.length === 0 && (
          <p className="emptyNote">
            {onlyFavorites ? "No favorites yet. Tap the heart on a restaurant to save it." : query ? `No restaurants match "${query}".` : "No restaurants match this filter."}
          </p>
        )}
      </section>
    </>
  );
};

export default FirmCollections;
