(function () {
  "use strict";

  var HK_BOUNDS = L.latLngBounds([22.18, 113.82], [22.57, 114.45]);
  var STREET_ZOOM = 17;

  var countEl = document.getElementById("count");
  var statusEl = document.getElementById("geo-status");
  var unknownEl = document.getElementById("unknown-note");
  var listEl = document.getElementById("list");
  var listMeta = document.getElementById("list-meta");
  var searchForm = document.getElementById("search-form");
  var searchInput = document.getElementById("search");
  var depositButton = document.getElementById("filter-deposit");
  var rmbButton = document.getElementById("filter-rmb");
  var fxButton = document.getElementById("filter-fx");
  var chequeButton = document.getElementById("filter-cheque");
  var nearestButton = document.getElementById("btn-nearest");
  var hongKongButton = document.getElementById("btn-hk");
  var locateButton = document.getElementById("btn-locate");
  var listButton = document.getElementById("btn-list");
  var aboutButton = document.getElementById("btn-about");
  var listOverlay = document.getElementById("list-overlay");
  var aboutOverlay = document.getElementById("about-overlay");
  var listClose = document.getElementById("list-close");
  var aboutClose = document.getElementById("about-close");
  var detailSheet = document.getElementById("detail-sheet");
  var detailClose = document.getElementById("detail-close");
  var detailKicker = document.getElementById("detail-kicker");
  var detailBody = document.getElementById("detail-body");

  var filters = { deposit: false, rmb: false, fx: false, cheque: false, query: "" };
  var filterControls = [
    { key: "deposit", button: depositButton },
    { key: "rmb", button: rmbButton },
    { key: "fx", button: fxButton },
    { key: "cheque", button: chequeButton }
  ];
  var atms = [];
  var atmById = new Map();
  var markerById = new Map();
  var displayLatLng = new Map();
  var paintedId = null;
  var cluster = null;
  var map = null;
  var userLayer = null;
  var userLatLng = null;
  var selected = null;
  var pinnedByUser = false;
  var dataReady = false;
  var viewToken = 0;
  var detailOpen = false;
  var viewBeforeDetail = null;
  var ignoreMapClick = false;

  filterControls.forEach(function (control) {
    control.button.addEventListener("click", function () {
      filters[control.key] = !filters[control.key];
      control.button.setAttribute("aria-pressed", filters[control.key] ? "true" : "false");
      writeFilters();
      refresh({ recenter: true });
    });
  });
  readFilters();

  searchForm.addEventListener("submit", function (event) {
    event.preventDefault();
  });

  var searchTimer = 0;
  searchInput.addEventListener("input", function () {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(function () {
      filters.query = searchInput.value.trim().toLowerCase();
      writeFilters();
      refresh({ recenter: false });
    }, 120);
  });

  nearestButton.addEventListener("click", function () {
    if (!userLatLng) return;
    pinnedByUser = false;
    var matched = atms.filter(matches);
    var nearest = closest(matched);
    if (!nearest) return;
    select(nearest, { pinUser: false, pan: "user", openDetail: true, restoreView: false, scroll: true });
  });

  hongKongButton.addEventListener("click", function () {
    hideDetail(false);
    map.fitBounds(HK_BOUNDS, { padding: [20, 20], animate: !prefersReducedMotion() });
  });

  locateButton.addEventListener("click", requestLocation);

  listButton.addEventListener("click", function () {
    openOverlay(listOverlay, listButton, listClose);
  });
  aboutButton.addEventListener("click", function () {
    openOverlay(aboutOverlay, aboutButton, aboutClose);
  });
  listClose.addEventListener("click", function () { closeOverlay(listOverlay, listButton); });
  aboutClose.addEventListener("click", function () { closeOverlay(aboutOverlay, aboutButton); });
  listOverlay.addEventListener("click", function (event) {
    if (event.target === listOverlay) closeOverlay(listOverlay, listButton);
  });
  aboutOverlay.addEventListener("click", function (event) {
    if (event.target === aboutOverlay) closeOverlay(aboutOverlay, aboutButton);
  });
  detailClose.addEventListener("click", function () { hideDetail(true); });
  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    if (!aboutOverlay.hidden) closeOverlay(aboutOverlay, aboutButton);
    else if (!listOverlay.hidden) closeOverlay(listOverlay, listButton);
    else if (detailOpen) hideDetail(true);
  });

  setupMap();
  requestLocation();
  loadData();

  function setupMap() {
    map = L.map("map", { zoomControl: true, minZoom: 4, maxZoom: 19 });
    map.fitBounds(HK_BOUNDS, { animate: false });
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", {
      attribution: 'Tiles &copy; Esri &mdash; Sources: Esri, HERE, Garmin, USGS, Intermap, INCREMENT P, NRCan, Esri Japan, METI, Esri China (Hong Kong), Esri Korea, Esri (Thailand), NGCC, &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, and the GIS User Community',
      maxZoom: 19
    }).addTo(map);
    map.on("click", function () {
      if (ignoreMapClick) {
        ignoreMapClick = false;
        return;
      }
      if (detailOpen) hideDetail(true);
    });

    cluster = L.markerClusterGroup({
      showCoverageOnHover: false,
      maxClusterRadius: 46,
      spiderfyOnMaxZoom: true,
      disableClusteringAtZoom: 16,
      iconCreateFunction: function (group) {
        return L.divIcon({
          className: "cluster-pin",
          html: "<span>" + group.getChildCount() + "</span>",
          iconSize: [40, 40],
          iconAnchor: [20, 20]
        });
      }
    });
    map.addLayer(cluster);
    userLayer = L.layerGroup().addTo(map);
    window.addEventListener("resize", function () {
      map.invalidateSize();
    });
  }

  function loadData() {
    fetch("data/atms.json")
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      })
      .then(function (payload) {
        if (!payload || !Array.isArray(payload.atms)) throw new Error("Unexpected ATM file");
        atms = payload.atms;
        atms.forEach(function (atm) {
          classify(atm);
          atmById.set(atm.id, atm);
        });
        buildMarkers();
        dataReady = true;
        map.invalidateSize();
        refresh({ recenter: Boolean(userLatLng) });
      })
      .catch(function () {
        countEl.textContent = "ATM data did not load";
        statusEl.textContent = "Start a static file server in this folder, then open the page again.";
      });
  }

  function buildMarkers() {
    var groups = new Map();
    atms.forEach(function (atm) {
      var key = Number(atm.lat).toFixed(5) + "," + Number(atm.lng).toFixed(5);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(atm);
    });
    groups.forEach(function (group) {
      group.sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
      group.forEach(function (atm, index) {
        displayLatLng.set(atm.id, offsetLatLng(atm, index, group.length));
      });
    });

    atms.forEach(function (atm) {
      var marker = L.marker(displayLatLng.get(atm.id), {
        icon: iconFor(atm, false),
        keyboard: true,
        title: atm.bank + ". " + atm.address,
        riseOnHover: true
      });
      marker.on("click", function (event) {
        ignoreMapClick = true;
        if (event.originalEvent) L.DomEvent.stopPropagation(event.originalEvent);
        select(atm, { pinUser: true, pan: "atm", openDetail: true, restoreView: true, scroll: true });
      });
      markerById.set(atm.id, marker);
    });
  }

  function offsetLatLng(atm, index, count) {
    var lat = Number(atm.lat);
    var lng = Number(atm.lng);
    if (count <= 1) return L.latLng(lat, lng);
    var angle = (2 * Math.PI * index) / count - Math.PI / 2;
    var meters = 12 + count * 2;
    var dLat = (meters * Math.cos(angle)) / 111320;
    var dLng = (meters * Math.sin(angle)) / (111320 * Math.cos(lat * Math.PI / 180));
    return L.latLng(lat + dLat, lng + dLng);
  }

  function iconFor(atm, isSelected) {
    var bankClass = atm.bank === "HSBC" ? "pin-hsbc" : "pin-hs";
    var letter = atm.bank === "HSBC" ? "H" : "S";
    var selectedClass = isSelected ? " is-selected" : "";
    return L.divIcon({
      className: "pin-icon",
      html: '<span class="pin ' + bankClass + selectedClass + '">' + letter + "</span>",
      iconSize: [32, 32],
      iconAnchor: [16, 16],
      popupAnchor: [0, -18]
    });
  }

  function requestLocation() {
    statusEl.textContent = "Requesting your location…";
    if (!navigator.geolocation) {
      applyPosition(null);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      function (position) { applyPosition(position); },
      function () { applyPosition(null); },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }

  function applyPosition(position) {
    if (!position || !position.coords) {
      userLatLng = null;
      userLayer.clearLayers();
      nearestButton.disabled = true;
      statusEl.textContent = "Location off. Map centred on Hong Kong. Search by address or district.";
      if (!pinnedByUser) selected = null;
      if (dataReady) refresh({ recenter: false });
      if (map && !map.getBounds().intersects(HK_BOUNDS)) {
        map.fitBounds(HK_BOUNDS, { animate: false });
      }
      return;
    }
    var lat = position.coords.latitude;
    var lng = position.coords.longitude;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      applyPosition(null);
      return;
    }
    userLatLng = { lat: lat, lng: lng, accuracy: position.coords.accuracy };
    nearestButton.disabled = false;
    drawUser();
    statusEl.textContent = "Location found. Distances are straight-line, not walking.";
    pinnedByUser = false;
    if (dataReady) {
      map.invalidateSize();
      refresh({ recenter: true });
    }
  }

  function drawUser() {
    userLayer.clearLayers();
    if (!userLatLng) return;
    var here = L.latLng(userLatLng.lat, userLatLng.lng);
    var accuracy = Number(userLatLng.accuracy);
    if (Number.isFinite(accuracy) && accuracy >= 20 && accuracy <= 1500) {
      L.circle(here, {
        radius: accuracy,
        color: "#1d4f91",
        weight: 1,
        fillColor: "#1d4f91",
        fillOpacity: 0.08
      }).addTo(userLayer);
    }
    L.circleMarker(here, {
      radius: 7,
      color: "#ffffff",
      weight: 3,
      fillColor: "#1d4f91",
      fillOpacity: 1
    }).bindTooltip("You").addTo(userLayer);
  }

  function classify(atm) {
    var text = atm.functions == null ? null : atm.functions.join(" ").toLowerCase();
    var codes = atm.withdrawalCurrencies;
    atm.deposit = text == null ? null : text.indexOf("cash deposit") !== -1;
    atm.cheque = text == null ? null : text.indexOf("cheque deposit") !== -1;
    atm.rmb = codes == null ? null : codes.indexOf("RMB") !== -1;
    var named = text != null && text.indexOf("foreign currency") !== -1;
    var other = codes == null ? null : codes.some(function (code) {
      return code !== "HKD" && code !== "RMB";
    });
    if (named || other === true) atm.fx = true;
    else if (other === false) atm.fx = false;
    else atm.fx = null;
  }

  function matches(atm) {
    if (filters.deposit && atm.deposit !== true) return false;
    if (filters.rmb && atm.rmb !== true) return false;
    if (filters.fx && atm.fx !== true) return false;
    if (filters.cheque && atm.cheque !== true) return false;
    if (!filters.query) return true;
    var hay = [
      atm.bank,
      atm.district,
      atm.address,
      (atm.functions || []).join(" "),
      atm.currencies || ""
    ].join(" ").toLowerCase();
    return filters.query.split(/\s+/).every(function (token) {
      return token && hay.indexOf(token) !== -1;
    });
  }

  function searchOnly(atm) {
    var saved = {
      deposit: filters.deposit,
      rmb: filters.rmb,
      fx: filters.fx,
      cheque: filters.cheque
    };
    filters.deposit = false;
    filters.rmb = false;
    filters.fx = false;
    filters.cheque = false;
    var ok = matches(atm);
    filters.deposit = saved.deposit;
    filters.rmb = saved.rmb;
    filters.fx = saved.fx;
    filters.cheque = saved.cheque;
    return ok;
  }

  function readFilters() {
    var params = new URLSearchParams(window.location.search);
    filterControls.forEach(function (control) {
      filters[control.key] = params.get(control.key) === "1";
      control.button.setAttribute("aria-pressed", filters[control.key] ? "true" : "false");
    });
    var query = params.get("q") || "";
    searchInput.value = query;
    filters.query = query.trim().toLowerCase();
  }

  function writeFilters() {
    var params = new URLSearchParams();
    filterControls.forEach(function (control) {
      if (filters[control.key]) params.set(control.key, "1");
    });
    var query = searchInput.value.trim();
    if (query) params.set("q", query);
    var next = params.toString();
    var url = next ? window.location.pathname + "?" + next : window.location.pathname;
    window.history.replaceState(null, "", url);
  }

  function refresh(options) {
    if (!dataReady) return;
    var matched = atms.filter(matches);
    var previousId = selected && selected.id;
    if (selected && !matched.some(function (atm) { return atm.id === selected.id; })) {
      selected = null;
      pinnedByUser = false;
      hideDetail(false);
    }
    if (!pinnedByUser && userLatLng && matched.length) {
      selected = closest(matched);
    }
    if (options && options.recenter) viewBeforeDetail = null;
    syncMarkers(matched);
    renderCount(matched);
    renderUnknown(matched);
    renderList(matched);
    renderDetail();
    if (options && options.recenter && userLatLng && selected && selected.id !== previousId) {
      frameUser(selected);
    } else if (options && options.recenter && userLatLng && selected && !previousId) {
      frameUser(selected);
    }
  }

  function syncMarkers(matched) {
    cluster.clearLayers();
    cluster.addLayers(matched.map(function (atm) { return markerById.get(atm.id); }));
    paintSelection();
  }

  function paintSelection() {
    var nextId = selected ? selected.id : null;
    if (paintedId && paintedId !== nextId) {
      var previousMarker = markerById.get(paintedId);
      var previousAtm = atmById.get(paintedId);
      if (previousMarker && previousAtm) {
        previousMarker.setIcon(iconFor(previousAtm, false));
        previousMarker.setZIndexOffset(0);
      }
    }
    if (nextId) {
      var marker = markerById.get(nextId);
      marker.setIcon(iconFor(atmById.get(nextId), true));
      marker.setZIndexOffset(1000);
    }
    paintedId = nextId;
  }

  function renderCount(matched) {
    var hsbc = matched.filter(function (atm) { return atm.bank === "HSBC"; }).length;
    var hangseng = matched.length - hsbc;
    var label = matched.length === atms.length
      ? String(atms.length) + " ATMs"
      : String(matched.length) + " of " + atms.length + " ATMs";
    countEl.textContent = label + ", HSBC " + hsbc + ", Hang Seng " + hangseng;
  }

  function renderUnknown() {
    var active = filterControls.some(function (control) { return filters[control.key]; });
    if (!active) {
      unknownEl.hidden = true;
      return;
    }
    var hidden = atms.filter(function (atm) {
      if (!searchOnly(atm)) return false;
      return filterControls.some(function (control) {
        return filters[control.key] && atm[control.key] == null;
      });
    }).length;
    if (!hidden) {
      unknownEl.hidden = true;
      return;
    }
    unknownEl.hidden = false;
    unknownEl.textContent = hidden + (hidden === 1 ? " ATM is hidden" : " ATMs are hidden") + " because a selected service is unknown.";
  }

  function renderList(matched) {
    listMeta.textContent = userLatLng
      ? "Sorted by straight-line distance"
      : "Sorted by district";
    listEl.replaceChildren();
    if (!matched.length) {
      var empty = document.createElement("li");
      empty.className = "empty-row";
      empty.textContent = "No ATMs match. Turn a filter off or try another address.";
      listEl.appendChild(empty);
      return;
    }
    var ordered = matched.slice().sort(compareAtms);
    var fragment = document.createDocumentFragment();
    ordered.forEach(function (atm) {
      var item = document.createElement("li");
      var button = document.createElement("button");
      button.type = "button";
      button.className = "result";
      button.dataset.id = atm.id;
      button.dataset.bank = atm.bank;
      if (selected && selected.id === atm.id) button.setAttribute("aria-current", "true");

      var bank = document.createElement("span");
      bank.className = "bank-name " + (atm.bank === "HSBC" ? "hsbc" : "hs");
      bank.textContent = atm.bank;

      var dist = document.createElement("span");
      dist.className = "result-dist";
      var meters = distanceMeters(atm);
      dist.textContent = meters == null ? "" : formatDistance(meters);

      var addr = document.createElement("span");
      addr.className = "result-addr";
      addr.textContent = atm.address;

      var svc = document.createElement("span");
      svc.className = "result-svc";
      svc.textContent = serviceSummary(atm);

      button.append(bank, dist, addr, svc);
      button.addEventListener("click", function () {
        closeOverlay(listOverlay, listButton);
        select(atm, { pinUser: true, pan: "atm", openDetail: true, restoreView: true, scroll: false });
      });
      item.appendChild(button);
      fragment.appendChild(item);
    });
    listEl.appendChild(fragment);
  }

  function serviceSummary(atm) {
    var parts = [];
    if (atm.deposit === true) parts.push("Cash deposit");
    else if (atm.deposit == null) parts.push("Cash deposit unknown");
    if (atm.rmb === true) parts.push("RMB");
    else if (atm.rmb == null) parts.push("RMB unknown");
    if (atm.fx === true) parts.push("Foreign currency");
    else if (atm.fx == null) parts.push("Foreign currency unknown");
    if (atm.cheque === true) parts.push("Cheque deposit");
    else if (atm.cheque == null) parts.push("Cheque deposit unknown");
    if (!parts.length) return "None of these services";
    return parts.join(", ");
  }

  function compareAtms(a, b) {
    if (userLatLng) {
      var delta = distanceMeters(a) - distanceMeters(b);
      if (delta) return delta;
    } else {
      var district = a.district.localeCompare(b.district, "en");
      if (district) return district;
    }
    var bank = a.bank.localeCompare(b.bank, "en");
    if (bank) return bank;
    return a.address.localeCompare(b.address, "en");
  }

  function renderDetail() {
    if (!selected) {
      detailKicker.hidden = true;
      detailBody.replaceChildren();
      return;
    }
    var atm = selected;
    detailBody.replaceChildren();

    var nearest = userLatLng && !pinnedByUser;
    if (userLatLng && pinnedByUser) {
      var matched = atms.filter(matches);
      var top = closest(matched);
      nearest = top && top.id === atm.id;
    }
    detailKicker.hidden = !nearest;

    var head = document.createElement("div");
    head.className = "detail-head";
    var heading = document.createElement("h3");
    heading.id = "detail-heading";
    heading.className = atm.bank === "HSBC" ? "bank-hsbc" : "bank-hs";
    heading.append(detailIcon("bank"), document.createTextNode(atm.bank));
    var distance = document.createElement("p");
    distance.className = "detail-distance";
    var meters = distanceMeters(atm);
    distance.append(
      detailIcon("distance"),
      document.createTextNode(meters == null ? "Distance unavailable" : formatDistance(meters))
    );
    head.append(heading, distance);
    detailBody.appendChild(head);

    var addressWrap = document.createElement("div");
    addressWrap.className = "detail-address";
    var addressText = document.createElement("div");
    var address = document.createElement("p");
    address.textContent = atm.address;
    addressText.appendChild(address);
    if (atm.district) {
      var district = document.createElement("p");
      district.className = "detail-district";
      district.textContent = atm.district;
      addressText.appendChild(district);
    }
    addressWrap.append(detailIcon("address"), addressText);
    detailBody.appendChild(addressWrap);

    var rows = document.createElement("ul");
    rows.className = "detail-rows";
    rows.appendChild(hoursRow(atm.hours));
    rows.appendChild(flagRow("deposit", "Cash deposit", atm.deposit));
    rows.appendChild(flagRow("rmb", "RMB withdrawal", atm.rmb));
    rows.appendChild(flagRow("fx", "Foreign-currency withdrawal", atm.fx));
    rows.appendChild(flagRow("cheque", "Cheque deposit", atm.cheque));
    detailBody.appendChild(rows);

    var extra = document.createElement("div");
    extra.className = "extra";
    addExtra(extra, "Currencies", atm.currencies || "Not listed");
    addExtra(extra, "Services", (atm.functions || []).join(", ") || "Not listed");
    if (atm.access) addExtra(extra, "Access", atm.access);
    if (atm.network) addExtra(extra, "Networks", atm.network);
    detailBody.appendChild(extra);
  }

  var DAY_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  var DAY_SHORT = { Monday: "Mon", Tuesday: "Tue", Wednesday: "Wed", Thursday: "Thu", Friday: "Fri", Saturday: "Sat", Sunday: "Sun" };

  function hoursRow(raw) {
    var item = document.createElement("li");
    var label = document.createElement("span");
    label.className = "row-label";
    label.append(detailIcon("hours"), document.createTextNode("Hours"));
    var value = document.createElement("p");
    value.className = "row-value";
    var hours = describeHours(raw);
    if (hours.missing) {
      value.textContent = "Not published";
      value.className += " flag-unknown";
    } else if (hours.prose) {
      item.className = "row-stack";
      value.textContent = hours.prose;
    } else {
      if (hours.lines.length > 1) item.className = "row-stack";
      hours.lines.forEach(function (line) {
        var row = document.createElement("span");
        row.className = "hours-line";
        if (line.when) {
          var when = document.createElement("span");
          when.className = "hours-when";
          when.textContent = line.when;
          row.appendChild(when);
        }
        row.appendChild(document.createTextNode(line.text));
        value.appendChild(row);
      });
      if (hours.note) {
        var note = document.createElement("span");
        note.className = "hours-note";
        note.textContent = hours.note;
        value.appendChild(note);
      }
    }
    item.append(label, value);
    return item;
  }

  function describeHours(raw) {
    var text = raw == null ? "" : String(raw).trim();
    if (!text) return { missing: true };
    if (/^24[-\s]?hours$/i.test(text)) {
      return { lines: [{ text: "Open 24 hours" }] };
    }
    var clock = text.match(/^(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})$/);
    if (clock) {
      return { lines: [{ text: openClose(clock[1], clock[2]) }] };
    }
    var around = text.match(/^Around\s+(\d{2}:\d{2})\s*-\s*midnight\s+(\d{2}:\d{2})\s*\((.+)\)\s*$/i);
    if (around) {
      return {
        lines: [{ text: "Opens around " + around[1] + ", closes around " + around[2] }],
        note: around[3]
      };
    }
    var lines = text.split("\n");
    var dayRe = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday):\s*(\d{2}:\d{2})-(\d{2}:\d{2})$/;
    var parsed = lines.map(function (line) { return dayRe.exec(line.trim()); });
    if (parsed.length && parsed.every(Boolean)) {
      var groups = [];
      parsed.forEach(function (match) {
        var index = DAY_ORDER.indexOf(match[1]);
        var span = match[2] + "-" + match[3];
        var last = groups[groups.length - 1];
        if (last && last.span === span && last.endIndex === index - 1) {
          last.end = match[1];
          last.endIndex = index;
        } else {
          groups.push({ start: match[1], end: match[1], endIndex: index, open: match[2], close: match[3], span: span });
        }
      });
      var everyDay = groups.length === 1 && groups[0].start === "Monday" && groups[0].end === "Sunday";
      return {
        lines: groups.map(function (group) {
          return {
            when: everyDay ? "Every day" : dayLabel(group.start, group.end),
            text: openClose(group.open, group.close)
          };
        })
      };
    }
    return { prose: text };
  }

  function dayLabel(start, end) {
    if (start === end) return DAY_SHORT[start];
    return DAY_SHORT[start] + "–" + DAY_SHORT[end];
  }

  function openClose(open, close) {
    return "Opens " + open + ", closes " + close;
  }

  function detailIcon(name) {
    var shapes = {
      bank: '<path d="M4 10 12 4l8 6"/><path d="M6 10v8M10 10v8M14 10v8M18 10v8"/><path d="M4 18h16"/>',
      address: '<path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.2"/>',
      hours: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4.5l2.8 1.8"/>',
      fx: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M8 12h5"/><path d="M11 9.5 13.5 12 11 14.5"/>',
      rmb: '<circle cx="12" cy="12" r="8"/><path d="M8 10h8M9 8.5 12 13l3-4.5M12 13v3.5"/>',
      deposit: '<path d="M12 3.5v9"/><path d="M8 9.5 12 13.5 16 9.5"/><path d="M5 16.5h14"/><path d="M6 16.5V20h12v-3.5"/>',
      cheque: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M7 10h10M7 13.5h6"/>',
      distance: '<circle cx="6" cy="17" r="2.2"/><circle cx="17.5" cy="6.5" r="2.2"/><path d="M7.8 15.4 15.6 8.2"/>'
    };
    var holder = document.createElement("span");
    holder.className = "detail-icon";
    holder.setAttribute("aria-hidden", "true");
    holder.innerHTML = '<svg viewBox="0 0 24 24">' + shapes[name] + "</svg>";
    return holder;
  }

  function flagRow(iconName, labelText, value) {
    var item = document.createElement("li");
    var label = document.createElement("span");
    label.className = "row-label";
    label.append(detailIcon(iconName), document.createTextNode(labelText));
    var text = document.createElement("p");
    var word = value === true ? "Yes" : value === false ? "No" : "Unknown";
    text.textContent = word;
    text.className = "row-value " + (value === true ? "flag-yes" : value === false ? "flag-no" : "flag-unknown");
    item.append(label, text);
    return item;
  }

  function addExtra(container, label, value) {
    var paragraph = document.createElement("p");
    var name = document.createElement("span");
    name.className = "label";
    name.textContent = label + " ";
    paragraph.appendChild(name);
    paragraph.appendChild(document.createTextNode(value));
    container.appendChild(paragraph);
  }

  function select(atm, options) {
    selected = atm;
    if (options.pinUser) pinnedByUser = true;
    paintSelection();
    markListCurrent(options.scroll);
    if (options.openDetail) {
      if (options.restoreView) rememberView();
      else viewBeforeDetail = null;
      showDetail();
    } else {
      renderDetail();
    }
    if (options.pan === "user" && userLatLng) frameUser(atm);
    else if (options.pan === "atm") panToAtm(atm);
  }

  function rememberView() {
    if (viewBeforeDetail) return;
    viewBeforeDetail = { center: map.getCenter(), zoom: map.getZoom() };
  }

  function showDetail() {
    detailOpen = true;
    detailSheet.hidden = false;
    renderDetail();
    detailBody.scrollTop = 0;
    window.requestAnimationFrame(function () {
      detailBody.scrollTop = 0;
    });
  }

  function hideDetail(restore) {
    detailOpen = false;
    detailSheet.hidden = true;
    if (restore && viewBeforeDetail) {
      var saved = viewBeforeDetail;
      viewBeforeDetail = null;
      viewToken += 1;
      map.setView(saved.center, saved.zoom, { animate: !prefersReducedMotion() });
      return;
    }
    if (!restore) viewBeforeDetail = null;
  }

  function openOverlay(overlay, button, closeButton) {
    overlay.hidden = false;
    button.setAttribute("aria-expanded", "true");
    closeButton.focus();
  }

  function closeOverlay(overlay, button) {
    if (overlay.hidden) return;
    overlay.hidden = true;
    button.setAttribute("aria-expanded", "false");
    button.focus();
  }

  function markListCurrent(scroll) {
    var current = listEl.querySelector("[aria-current='true']");
    if (current) current.removeAttribute("aria-current");
    if (!selected) return;
    var button = listEl.querySelector('button[data-id="' + selected.id + '"]');
    if (!button) return;
    button.setAttribute("aria-current", "true");
    if (scroll) button.scrollIntoView({ block: "nearest" });
  }

  function panToAtm(atm) {
    var marker = markerById.get(atm.id);
    var token = ++viewToken;
    cluster.zoomToShowLayer(marker, function () {
      if (token !== viewToken) return;
    });
  }

  function frameUser(atm) {
    var here = L.latLng(userLatLng.lat, userLatLng.lng);
    var there = L.latLng(Number(atm.lat), Number(atm.lng));
    var meters = here.distanceTo(there);
    map.invalidateSize();
    if (meters > 30000) {
      statusEl.textContent = "You are far from Hong Kong. The nearest listed ATM is selected. Distances are straight-line, not walking.";
      map.fitBounds(L.latLngBounds(here, there).pad(0.3), {
        padding: [36, 36],
        maxZoom: 12,
        animate: !prefersReducedMotion()
      });
      return;
    }
    statusEl.textContent = "Map centred on you. The nearest ATM is selected. Distances are straight-line, not walking.";
    var size = map.getSize();
    var minDim = Math.min(size.x, size.y) || 320;
    var metersPerPixel = Math.max(meters, 40) / (minDim * 0.36);
    var zoom = Math.log2((156543.03392 * Math.cos(here.lat * Math.PI / 180)) / metersPerPixel);
    zoom = Math.max(12, Math.min(16, Math.round(zoom)));
    moveMap(function () {
      if (prefersReducedMotion()) map.setView(here, zoom, { animate: false });
      else map.flyTo(here, zoom, { duration: 0.7 });
    }, here, zoom);
  }

  function moveMap(action, target, zoom, after) {
    var center = map.getCenter();
    var unchanged = map.getZoom() === zoom && center.distanceTo(target) < 8;
    if (unchanged) {
      if (after) after();
      return;
    }
    var token = ++viewToken;
    map.once("moveend", function () {
      if (token !== viewToken) return;
      if (after) after();
    });
    action();
  }

  function closest(list) {
    var best = null;
    var bestDistance = Infinity;
    list.forEach(function (atm) {
      var meters = distanceMeters(atm);
      if (meters < bestDistance) {
        bestDistance = meters;
        best = atm;
      }
    });
    return best;
  }

  function distanceMeters(atm) {
    if (!userLatLng) return null;
    return L.latLng(userLatLng.lat, userLatLng.lng).distanceTo(
      L.latLng(Number(atm.lat), Number(atm.lng))
    );
  }

  function formatDistance(meters) {
    if (meters < 1000) return Math.round(meters) + " m straight-line";
    var km = meters / 1000;
    var text = km < 10 ? km.toFixed(1) : String(Math.round(km));
    return text + " km straight-line";
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character];
    });
  }

  function prefersReducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
})();
