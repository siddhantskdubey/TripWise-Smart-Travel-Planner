

const state = {
  trips: [],
  activeTripId: null,
  destination: null,
  editingId: null,
  editingTripId: null,
  favourites: [],
};

function $(id) {
  return document.getElementById(id);
}



function isPlace(place) {
  if (!place || typeof place.name !== "string" || typeof place.timezone !== "string") return false;
  if (!Number.isFinite(place.latitude) || !Number.isFinite(place.longitude)) return false;

  try {
    new Date().toLocaleTimeString("en-IN", { timeZone: place.timezone });
    return true;
  } catch (error) {
    return false;
  }
}

function isDate(text) {
  return /^\d{4}-\d{2}-\d{2}$/.test(text);
}

function isTime(text) {
  return /^\d{2}:\d{2}$/.test(text);
}

function isTrip(trip) {
  return Boolean(trip) &&
    typeof trip.id === "string" &&
    typeof trip.name === "string" &&
    isDate(trip.start) &&
    isDate(trip.end) &&
    trip.end >= trip.start &&
    Number(trip.budget) > 0 &&
    isPlace(trip.destination) &&
    Array.isArray(trip.activities);
}

function isActivity(item) {
  return Boolean(item) &&
    typeof item.id === "string" &&
    typeof item.title === "string" &&
    isDate(item.date) &&
    isTime(item.start) &&
    isTime(item.end) &&
    Number(item.cost) >= 0;
}

function hasUniqueId(record, index, list) {
  return list.findIndex(function (other) {
    return other.id === record.id;
  }) === index;
}

function loadData() {
  let raw = null;
  let damaged = false;

  try {
    raw = localStorage.getItem("tripwise");
    const saved = JSON.parse(raw);

    if (!saved) return;

    const trips = Array.isArray(saved.trips) ? saved.trips : [];

    state.trips = trips.filter(isTrip).filter(hasUniqueId);
    damaged = state.trips.length !== trips.length;

    state.trips.forEach(function (trip) {
      const activities = trip.activities.filter(isActivity).filter(hasUniqueId);

      if (activities.length !== trip.activities.length) damaged = true;

      activities.forEach(function (item) {
        item.cost = Number(item.cost);
        item.location = item.location || "";
        item.notes = item.notes || "";
      });

      trip.activities = activities;
      trip.budget = Number(trip.budget);
      trip.notes = trip.notes || "";
    });

    state.activeTripId = saved.activeTripId;
    state.destination = isPlace(saved.destination) ? saved.destination : null;

    const favourites = Array.isArray(saved.favourites)
      ? saved.favourites.filter(isPlace)
      : [];

    state.favourites = favourites.filter(function (place, index) {
      return favourites.findIndex(function (other) {
        return isSamePlace(place, other);
      }) === index;
    });


  } catch (error) {
    damaged = true;
  }

  if (damaged && raw) {
    try {
      localStorage.setItem("tripwise-backup", raw);
    } catch (error) {
      console.warn(error);
    }

    alert("Some saved data was damaged and has been skipped. A backup copy was attempted.");
  }
}

function saveData() {
  try {
    localStorage.setItem("tripwise", JSON.stringify(state));
  } catch (error) {
    alert("Your browser could not save this change.");
  }
}

function safe(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function getActiveTrip() {
  return state.trips.find(function (trip) {
    return trip.id === state.activeTripId;
  });
}

function showView(name) {
  document.querySelectorAll(".view").forEach(function (view) {
    view.hidden = view.id !== name;
  });

  document.querySelectorAll("[data-view]").forEach(function (button) {
    button.classList.toggle("active", button.dataset.view === name);
  });

  $("sidebar").classList.remove("open");
}



let searchTimer;
let places = [];
let searchController;

async function searchCities() {
  if (searchController) searchController.abort();

  searchController = new AbortController();

  const query = $("searchInput").value.trim();

  if (query.length < 2) {
    $("results").innerHTML = "";
    return;
  }

  $("results").innerHTML = "<li>Searching…</li>";

  try {
    const response = await fetch(
      "https://geocoding-api.open-meteo.com/v1/search?count=6&name=" + encodeURIComponent(query),
      { signal: searchController.signal }
    );

    if (!response.ok) throw new Error("Search failed");

    const data = await response.json();

    if (query !== $("searchInput").value.trim()) return;

    places = data.results || [];

    $("results").innerHTML = places.map(function (place, index) {
      return `<li>
        <button data-index="${index}">
          ${safe(place.name)}, ${safe(place.admin1 || "")} ${safe(place.country || "")}
        </button>
      </li>`;
    }).join("") || "<li>No cities found. Check the spelling.</li>";

  } catch (error) {
    if (error.name === "AbortError") return;

    $("results").innerHTML = "<li>Search is unavailable. Type again to retry.</li>";
  }
}



function weatherLabel(code) {
  if (code === 0) return "Clear sky";
  if (code <= 3) return "Partly cloudy";
  if (code <= 48) return "Fog";
  if (code <= 57) return "Drizzle";
  if (code <= 67) return "Rain";
  if (code <= 77) return "Snow";
  if (code <= 82) return "Rain showers";
  if (code <= 86) return "Snow showers";

  return "Thunderstorm";
}

function makeFacts(pairs) {
  return pairs.map(function (pair) {
    return `<div><dt>${pair[0]}</dt><dd>${safe(pair[1])}</dd></div>`;
  }).join("");
}

function updateClock() {
  if (!state.destination) return;

  const zone = state.destination.timezone;

  const time = new Date().toLocaleTimeString("en-IN", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit"
  });

  $("localTime").textContent = "Local time " + time + " (" + zone + ")";
}

let weatherController;

async function getWeather(place, signal) {
  const url =
    "https://api.open-meteo.com/v1/forecast?latitude=" + place.latitude +
    "&longitude=" + place.longitude +
    "&timezone=auto" +
    "&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset";

  const response = await fetch(url, { signal: signal });

  if (!response.ok) throw new Error("Weather failed");

  return response.json();
}

async function loadDestination() {
  const place = state.destination;

  if (!place) return;

  if (weatherController) weatherController.abort();

  weatherController = new AbortController();

  const signal = weatherController.signal;

  $("status").textContent = "Loading weather…";
  $("retryBtn").hidden = true;
  $("destination").hidden = true;

  try {
    const data = await getWeather(place, signal);

    if (place !== state.destination) return;

    const now = data.current;
    const daily = data.daily;

    $("cityName").textContent = place.name + ", " + (place.country || "");

    $("facts").innerHTML = makeFacts([
      ["City", place.name],
      ["Country", place.country || "Not available"],
      ["Region", place.admin1 || "Not available"],
      ["Latitude", place.latitude],
      ["Longitude", place.longitude],
      ["Timezone", place.timezone],
      ["Population", place.population ? place.population.toLocaleString("en-IN") : "Not available"]
    ]);

    $("weather").innerHTML = makeFacts([
      ["Temperature", now.temperature_2m + " °C"],
      ["Condition", weatherLabel(now.weather_code)],
      ["Wind", now.wind_speed_10m + " km/h"],
      ["Humidity", now.relative_humidity_2m + "%"],
      ["Rain chance today", (daily.precipitation_probability_max[0] ?? "–") + "%"],

      ["Sunrise", daily.sunrise[0].split("T")[1]],
      ["Sunset", daily.sunset[0].split("T")[1]]
    ]);

    $("forecast").innerHTML = daily.time.map(function (date, i) {
      const day = new Date(date + "T00:00").toLocaleDateString("en-IN", {
        weekday: "short",
        day: "numeric"
      });

      return `<div>
        <strong>${day}</strong>
        <p>${weatherLabel(daily.weather_code[i])}</p>
        <p>${Math.round(daily.temperature_2m_max[i])}° / ${Math.round(daily.temperature_2m_min[i])}°</p>
      </div>`;
    }).join("");

    updateClock();
    renderFavourites();

    $("status").textContent = "";
    $("destination").hidden = false;

    loadPhoto(place, signal);

  } catch (error) {
    if (error.name === "AbortError") return;
    if (place !== state.destination) return;

    $("status").textContent = "Weather could not be loaded. Check your internet connection.";
    $("retryBtn").hidden = false;
  }
}



async function loadPhoto(place, signal) {
  $("banner").style.backgroundImage = "";
  $("description").textContent = "Loading description…";

  try {
    const response = await fetch(
      "https://en.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(place.name),
      { signal: signal }
    );

    if (!response.ok) throw new Error("No page");

    const data = await response.json();

    if (place !== state.destination) return;

    $("description").textContent = (data.extract || "").split(". ")[0];

    if (data.originalimage) {
      $("banner").style.backgroundImage =
        `linear-gradient(transparent 20%, rgba(0,0,0,.8)), url("${data.originalimage.source}")`;
    }

  } catch (error) {
    if (error.name === "AbortError") return;

    $("description").textContent = "No description or photo available.";
  }
}



function renderTrips() {
  $("tripList").innerHTML = state.trips.map(function (trip) {
    return `<li>
      <strong>${safe(trip.name)}</strong><br>
      ${safe(trip.destination.name)}, ${trip.start} to ${trip.end}<br>

      <button data-action="open" data-id="${trip.id}">Open</button>
      <button data-action="rename" data-id="${trip.id}">Edit</button>
      <button data-action="copy" data-id="${trip.id}">Duplicate</button>
      <button data-action="delete" data-id="${trip.id}">Delete</button>
    </li>`;
  }).join("") || "<li>No trips yet. Search for a city, then plan a trip.</li>";
}

function overlaps(a, b) {
  return a.id !== b.id &&
    a.date === b.date &&
    a.start < b.end &&
    b.start < a.end;
}



function renderStats() {
  let activityCount = 0;
  let spending = 0;

  for (const trip of state.trips) {
    for (const item of trip.activities) {
      activityCount++;
      spending += item.cost;
    }
  }

  $("stats").innerHTML = makeFacts([
    ["Saved trips", state.trips.length],
    ["Activities", activityCount],
    ["Favourites", state.favourites.length],
    ["Planned spending", "₹" + spending]
  ]);
}



function renderItinerary() {
  renderStats();

  const trip = getActiveTrip();

  $("noTrip").hidden = Boolean(trip);
  $("tripContent").hidden = !trip;
  $("tripTitle").textContent = trip ? trip.name : "Itinerary";

  if (!trip) return;

  $("tripNotes").textContent = trip.notes;

  const list = trip.activities.slice().sort(function (a, b) {
    return (a.date + a.start).localeCompare(b.date + b.start);
  });

  const category = $("categoryFilter").value;
  const date = $("dateFilter").value;

  const shown = list.filter(function (item) {
    return (!category || item.category === category) &&
      (!date || item.date === date);
  });

  $("activities").innerHTML = shown.map(function (item) {
    const clashes = list
      .filter(function (other) {
        return overlaps(item, other);
      })
      .map(function (other) {
        return other.title;
      });

    return `<li>
      <strong>${safe(item.title)}</strong> (${item.category})<br>
      ${item.date}, ${item.start}–${item.end}, ${safe(item.location)}, ₹${item.cost}

      <p>${safe(item.notes)}</p>

      ${clashes.length
        ? '<p class="warning">Overlaps with: ' + safe(clashes.join(", ")) + '</p>'
        : ""}

      <button data-action="edit" data-id="${item.id}">Edit</button>
      <button data-action="delete" data-id="${item.id}">Delete</button>
    </li>`;
  }).join("") || "<li>No activities to show. Add one or change the filters.</li>";

  renderBudget(trip);
}

function renderBudget(trip) {
  const spent = trip.activities.reduce(function (sum, item) {
    return sum + item.cost;
  }, 0);

  const byCategory = {};
  const byDate = {};

  for (const item of trip.activities) {
    byCategory[item.category] = (byCategory[item.category] || 0) + item.cost;
    byDate[item.date] = (byDate[item.date] || 0) + item.cost;
  }

  const days = (new Date(trip.end) - new Date(trip.start)) / 86400000 + 1;

  const percent = Math.round(spent / trip.budget * 100);

  const warning = spent > trip.budget
    ? '<p class="warning">You have exceeded your budget.</p>'
    : "";

  $("budget").innerHTML =
    warning +
    "<dl>" +
    makeFacts([
      ["Total budget", "₹" + trip.budget],
      ["Spent", "₹" + spent],
      ["Remaining", "₹" + (trip.budget - spent)],
      ["Daily average", "₹" + Math.round(spent / days)],
      ["Budget used", percent + "%"]
    ]) +
    `</dl><progress max="100" value="${Math.min(percent, 100)}"></progress>` +

    Object.keys(byCategory).map(function (name) {
      return `<p>${name}: ₹${byCategory[name]}
        <progress max="${spent || 1}" value="${byCategory[name]}"></progress>
      </p>`;
    }).join("") +

    Object.keys(byDate).sort().map(function (date) {
      return `<p>Spent on ${date}: ₹${byDate[date]}</p>`;
    }).join("");
}



function openActivityForm(activity) {
  const trip = getActiveTrip();
  const form = $("activityForm");

  form.reset();
  form.querySelector(".error").textContent = "";

  form.elements.date.min = trip.start;
  form.elements.date.max = trip.end;

  state.editingId = activity ? activity.id : null;

  if (activity) {
    for (const key in activity) {
      if (form.elements[key]) {
        form.elements[key].value = activity[key];
      }
    }
  }

  $("activityDialog").showModal();
}

let placeChoices = [];

function fillPlaces(current) {
  placeChoices = [current, state.destination]
    .concat(state.favourites)
    .filter(Boolean)
    .filter(function (place, index, list) {
      return list.findIndex(function (other) {
        return isSamePlace(place, other);
      }) === index;
    });

  $("tripForm").elements.place.innerHTML = placeChoices.map(function (place, index) {
    return `<option value="${index}">
      ${safe(place.name)}, ${safe(place.country || "")}
    </option>`;
  }).join("");
}

function clearFilters() {
  $("categoryFilter").value = "";
  $("dateFilter").value = "";
}



document.addEventListener("click", function (event) {
  const button = event.target.closest("button");

  if (!button) return;

  if (button.dataset.view) {
    showView(button.dataset.view);
  }

  if (button.hasAttribute("data-close")) {
    button.closest("dialog").close();
  }
});

$("menuBtn").addEventListener("click", function () {
  $("sidebar").classList.toggle("open");
});

$("refreshBtn").addEventListener("click", function () {
  showView("dashboard");

  if (state.destination) {
    loadDestination();
  } else {
    $("searchInput").focus();
  }
});

document.addEventListener("click", function (event) {
  if (!event.target.closest("#sidebar, #menuBtn")) {
    $("sidebar").classList.remove("open");
  }
});

$("retryBtn").addEventListener("click", loadDestination);

$("searchInput").addEventListener("input", function () {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(searchCities, 400);
});

$("results").addEventListener("click", function (event) {
  const button = event.target.closest("button");

  if (!button) return;

  state.destination = places[button.dataset.index];

  $("results").innerHTML = "";
  $("searchInput").value = "";

  saveData();
  showView("dashboard");
  loadDestination();
});



$("newTripBtn").addEventListener("click", function () {
  state.editingTripId = null;

  $("tripForm").querySelector("h2").textContent = "New trip";
  $("tripForm").reset();
  $("tripForm").querySelector(".error").textContent = "";

  fillPlaces(state.destination);

  $("tripDialog").showModal();
});

$("tripForm").addEventListener("submit", function (event) {
  event.preventDefault();

  const data = Object.fromEntries(new FormData(event.target));

  if (!data.name.trim() || data.end < data.start) {
    event.target.querySelector(".error").textContent =
      "Enter a name and an end date on or after the start date.";

    return;
  }

  data.budget = Number(data.budget);

  const chosenPlace = placeChoices[Number(data.place)];

  delete data.place;
  data.destination = chosenPlace;

  if (!(data.budget > 0)) return;

  const oldTrip = state.trips.find(function (trip) {
    return trip.id === state.editingTripId;
  });

  if (oldTrip) {
    const outside = oldTrip.activities.some(function (item) {
      return item.date < data.start || item.date > data.end;
    });

    if (outside) {
      event.target.querySelector(".error").textContent =
        "Some activities fall outside these dates. Move or delete them first.";

      return;
    }

    Object.assign(oldTrip, data);

    saveData();
    renderTrips();
    renderItinerary();

    $("tripDialog").close();

    return;
  }

  data.id = String(Date.now());
  data.created = new Date().toISOString();
  data.activities = [];

  state.trips.push(data);
  state.activeTripId = data.id;

  clearFilters();
  saveData();
  renderTrips();
  renderItinerary();

  $("tripDialog").close();
  showView("itinerary");
});



$("addActivityBtn").addEventListener("click", function () {
  openActivityForm();
});

$("activityForm").addEventListener("submit", function (event) {
  event.preventDefault();

  const data = Object.fromEntries(new FormData(event.target));

  if (!data.title.trim() || !data.location.trim() || data.end <= data.start) {
    event.target.querySelector(".error").textContent =
      "Fill in title and location. End time must be after start time.";

    return;
  }

  data.cost = Number(data.cost);
  data.id = state.editingId || String(Date.now());

  const trip = getActiveTrip();

  if (
    data.date < trip.start ||
    data.date > trip.end ||
    !(data.cost >= 0)
  ) {
    event.target.querySelector(".error").textContent =
      "Use a date within the trip and a cost of 0 or more.";

    return;
  }

  trip.activities = trip.activities.filter(function (item) {
    return item.id !== data.id;
  });

  trip.activities.push(data);

  saveData();
  renderItinerary();

  $("activityDialog").close();
});



$("activities").addEventListener("click", function (event) {
  const button = event.target.closest("button");

  if (!button) return;

  const trip = getActiveTrip();
  const id = button.dataset.id;

  if (button.dataset.action === "edit") {
    openActivityForm(
      trip.activities.find(function (item) {
        return item.id === id;
      })
    );

  } else if (confirm("Delete this activity?")) {
    trip.activities = trip.activities.filter(function (item) {
      return item.id !== id;
    });

    saveData();
    renderItinerary();
  }
});



$("tripList").addEventListener("click", function (event) {
  const button = event.target.closest("button");

  if (!button) return;

  const id = button.dataset.id;

  if (button.dataset.action === "open") {
    state.activeTripId = id;

    clearFilters();

    state.destination = getActiveTrip().destination;

    showView("itinerary");
    loadDestination();

  } else if (button.dataset.action === "rename") {
    const trip = state.trips.find(function (item) {
      return item.id === id;
    });

    const form = $("tripForm");

    form.reset();

    state.editingTripId = id;

    form.querySelector("h2").textContent = "Edit trip";
    form.querySelector(".error").textContent = "";

    ["name", "start", "end", "budget", "notes"].forEach(function (key) {
      form.elements[key].value = trip[key];
    });

    fillPlaces(trip.destination);

    $("tripDialog").showModal();

    return;

  } else if (button.dataset.action === "copy") {
    const trip = state.trips.find(function (item) {
      return item.id === id;
    });

    const copy = JSON.parse(JSON.stringify(trip));

    copy.id = String(Date.now());
    copy.name = trip.name + " (copy)";
    copy.created = new Date().toISOString();

    state.trips.push(copy);

  } else if (confirm("Delete this trip?")) {
    if (state.activeTripId === id) {
      state.activeTripId = null;
    }

    state.trips = state.trips.filter(function (trip) {
      return trip.id !== id;
    });

  } else {
    return;
  }

  saveData();
  renderTrips();
  renderItinerary();
});



function isSamePlace(a, b) {
  return a.latitude === b.latitude && a.longitude === b.longitude;
}

function renderFavourites() {
  renderStats();

  const saved = state.destination && state.favourites.some(function (place) {
    return isSamePlace(place, state.destination);
  });

  $("favBtn").textContent = saved ? "Remove favourite" : "Add to favourites";

  $("favList").innerHTML = state.favourites.map(function (place, index) {
    return `<li>
      ${safe(place.name)}, ${safe(place.country || "")}<br>

      <button data-action="open" data-index="${index}">Open</button>
      <button data-action="remove" data-index="${index}">Remove</button>
    </li>`;
  }).join("") || "<li>No favourites yet. Add one from the dashboard.</li>";
}

$("favBtn").addEventListener("click", function () {
  const others = state.favourites.filter(function (place) {
    return !isSamePlace(place, state.destination);
  });

  if (others.length === state.favourites.length) {
    others.push(state.destination);
  }

  state.favourites = others;

  saveData();
  renderFavourites();
});

$("favList").addEventListener("click", function (event) {
  const button = event.target.closest("button");

  if (!button) return;

  const index = Number(button.dataset.index);

  if (button.dataset.action === "open") {
    state.destination = state.favourites[index];

    showView("dashboard");
    loadDestination();

  } else {
    state.favourites.splice(index, 1);
  }

  saveData();
  renderFavourites();
});


$("searchNav").addEventListener("click", function () {
  showView("dashboard");
  $("searchInput").focus();
});

$("clearBtn").addEventListener("click", function () {
  if (!confirm("Delete all TripWise data?")) return;

  localStorage.removeItem("tripwise");
  localStorage.removeItem("tripwise-backup");

  location.reload();
});

$("categoryFilter").innerHTML +=
  Array.from($("activityForm").elements.category.options)
    .map(function (option) {
      return `<option>${option.value}</option>`;
    })
    .join("");

$("categoryFilter").addEventListener("change", renderItinerary);
$("dateFilter").addEventListener("input", renderItinerary);



let compareNumber = 0;

async function compareCity(name, boxId, requestNumber) {
  const box = $(boxId);

  box.textContent = "Loading…";

  try {
    const response = await fetch(
      "https://geocoding-api.open-meteo.com/v1/search?count=1&name=" + encodeURIComponent(name)
    );

    if (!response.ok) throw new Error("Search failed");

    const found = await response.json();

    if (requestNumber !== compareNumber) return;

    if (!found.results) {
      box.textContent = "No city found for " + name + ".";
      return;
    }

    const place = found.results[0];
    const data = await getWeather(place);

    if (requestNumber !== compareNumber) return;

    const now = data.current;

    const week =
      Math.round(Math.min(...data.daily.temperature_2m_min)) + "° to " +
      Math.round(Math.max(...data.daily.temperature_2m_max)) + "°";

    box.innerHTML =
      `<h3>${safe(place.name)}, ${safe(place.admin1 || "")} ${safe(place.country || "")}</h3><dl>` +
      makeFacts([
        ["Temperature", now.temperature_2m + " °C"],
        ["Condition", weatherLabel(now.weather_code)],
        ["Humidity", now.relative_humidity_2m + "%"],
        ["Wind", now.wind_speed_10m + " km/h"],
        ["Rain chance today", (data.daily.precipitation_probability_max[0] ?? "–") + "%"],
        ["Seven-day range", week],
        ["Timezone", place.timezone],
        ["Local time", new Date().toLocaleTimeString("en-IN", {
          timeZone: place.timezone,
          hour: "2-digit",
          minute: "2-digit"
        })],
        ["Coordinates", place.latitude + ", " + place.longitude],
        ["Population", place.population ? place.population.toLocaleString("en-IN") : "Not available"]
      ]) +
      "</dl>";

  } catch (error) {
    if (requestNumber === compareNumber) {
      box.textContent = "Could not load " + name + ". Press Compare to retry.";
    }
  }
}

$("compareForm").addEventListener("submit", function (event) {
  event.preventDefault();

  compareNumber++;

  compareCity(
    event.target.elements.first.value.trim(),
    "compareFirst",
    compareNumber
  );

  compareCity(
    event.target.elements.second.value.trim(),
    "compareSecond",
    compareNumber
  );
});



let conversionNumber = 0;

async function loadCurrencies() {
  const form = $("currencyForm");

  try {
    const response = await fetch("https://api.frankfurter.dev/v1/currencies");

    if (!response.ok) throw new Error("List failed");

    const options = Object.keys(await response.json())
      .map(function (code) {
        return `<option>${code}</option>`;
      })
      .join("");

    form.elements.from.innerHTML = options;
    form.elements.to.innerHTML = options;

    form.elements.from.value = "INR";
    form.elements.to.value = "USD";

  } catch (error) {
    $("conversion").textContent =
      "Currency list unavailable. Only INR and USD can be chosen until you reload.";

    form.elements.from.innerHTML = "<option>INR</option><option>USD</option>";
    form.elements.to.innerHTML = "<option>USD</option><option>INR</option>";
  }
}

async function convertCurrency(event) {
  if (event) event.preventDefault();

  const form = $("currencyForm");

  const amount = Number(form.elements.amount.value);
  const from = form.elements.from.value;
  const to = form.elements.to.value;

  if (!(amount > 0)) {
    $("conversion").textContent = "Enter an amount above 0.";
    return;
  }

  if (from === to) {
    conversionNumber++;

    $("conversion").textContent = amount + " " + to + " (same currency, rate 1)";

    return;
  }

  const requestNumber = ++conversionNumber;

  $("conversion").textContent = "Converting…";

  try {
    const response = await fetch(
      "https://api.frankfurter.dev/v1/latest?base=" + from + "&symbols=" + to
    );

    if (!response.ok) throw new Error("Rate failed");

    const data = await response.json();

    if (requestNumber !== conversionNumber) return;

    const rate = data.rates[to];

    $("conversion").textContent =
      `${amount} ${from} = ${(amount * rate).toFixed(2)} ${to}. ` +
      `Rate: 1 ${from} = ${rate} ${to}, dated ${data.date}.`;

  } catch (error) {
    if (requestNumber === conversionNumber) {
      $("conversion").textContent = "Conversion failed. Press Convert to retry.";
    }
  }
}

$("currencyForm").addEventListener("submit", convertCurrency);

$("swapBtn").addEventListener("click", function () {
  const form = $("currencyForm");

  const oldFrom = form.elements.from.value;

  form.elements.from.value = form.elements.to.value;
  form.elements.to.value = oldFrom;

  $("conversion").textContent = "";

  conversionNumber++;
});



$("quickCities").addEventListener("click", function (event) {
  const button = event.target.closest("button");

  if (!button) return;

  $("searchInput").value = button.textContent;
  $("searchInput").focus();

  searchCities();
});



loadData();


renderFavourites();
loadCurrencies();
renderTrips();
renderItinerary();
loadDestination();

setInterval(updateClock, 30000);
