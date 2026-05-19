// WeatherNow - app.js
// Handles Fetch API, jQuery AJAX, JSON parsing, error handling, debounce,
// localStorage recent searches, and Celsius/Fahrenheit toggle.

(function () {
  "use strict";

  const API_TIMEOUT = 10000;
  const DEBOUNCE_DELAY = 500;
  const MAX_RECENT_SEARCHES = 5;

  const elements = {
    form: document.getElementById("weatherForm"),
    cityInput: document.getElementById("cityInput"),
    searchBtn: document.getElementById("searchBtn"),
    validationMessage: document.getElementById("validationMessage"),

    errorBanner: document.getElementById("errorBanner"),
    errorMessage: document.getElementById("errorMessage"),
    retryBtn: document.getElementById("retryBtn"),

    cityName: document.getElementById("cityName"),
    weatherIcon: document.getElementById("weatherIcon"),
    temperature: document.getElementById("temperature"),
    weatherDescription: document.getElementById("weatherDescription"),
    humidity: document.getElementById("humidity"),
    windSpeed: document.getElementById("windSpeed"),
    localTime: document.getElementById("localTime"),

    forecastGrid: document.getElementById("forecastGrid"),
    recentSearches: document.getElementById("recentSearches"),
    unitToggleBtn: document.getElementById("unitToggleBtn"),
    statusText: document.getElementById("statusText"),
  };

  let debounceTimer = null;
  let currentUnit = "C";
  let lastRequestedCity = "";
  let latestSearchId = 0;

  // Store last successful weather data so unit toggle can convert without new API call.
  let weatherCache = null;

  const weatherCodeLookup = {
    0: { text: "Clear sky", icon: "☀️" },
    1: { text: "Mainly clear", icon: "🌤️" },
    2: { text: "Partly cloudy", icon: "⛅" },
    3: { text: "Overcast", icon: "☁️" },

    45: { text: "Fog", icon: "🌫️" },
    48: { text: "Depositing rime fog", icon: "🌫️" },

    51: { text: "Light drizzle", icon: "🌦️" },
    53: { text: "Moderate drizzle", icon: "🌦️" },
    55: { text: "Dense drizzle", icon: "🌧️" },

    56: { text: "Light freezing drizzle", icon: "🌧️" },
    57: { text: "Dense freezing drizzle", icon: "🌧️" },

    61: { text: "Slight rain", icon: "🌧️" },
    63: { text: "Moderate rain", icon: "🌧️" },
    65: { text: "Heavy rain", icon: "🌧️" },

    66: { text: "Light freezing rain", icon: "🌧️" },
    67: { text: "Heavy freezing rain", icon: "🌧️" },

    71: { text: "Slight snow fall", icon: "🌨️" },
    73: { text: "Moderate snow fall", icon: "🌨️" },
    75: { text: "Heavy snow fall", icon: "❄️" },
    77: { text: "Snow grains", icon: "❄️" },

    80: { text: "Slight rain showers", icon: "🌦️" },
    81: { text: "Moderate rain showers", icon: "🌧️" },
    82: { text: "Violent rain showers", icon: "⛈️" },

    85: { text: "Slight snow showers", icon: "🌨️" },
    86: { text: "Heavy snow showers", icon: "❄️" },

    95: { text: "Thunderstorm", icon: "⛈️" },
    96: { text: "Thunderstorm with slight hail", icon: "⛈️" },
    99: { text: "Thunderstorm with heavy hail", icon: "⛈️" },
  };

  function init() {
    renderRecentSearches();

    elements.form.addEventListener("submit", function (event) {
      event.preventDefault();
      const city = elements.cityInput.value.trim();
      loadWeather(city);
    });

    elements.cityInput.addEventListener("input", function () {
      clearTimeout(debounceTimer);

      const city = elements.cityInput.value.trim();

      if (city.length === 0) {
        clearValidation();
        return;
      }

      if (city.length < 2) {
        showValidation("Please enter at least 2 characters.");
        return;
      }

      clearValidation();

      debounceTimer = setTimeout(function () {
        loadWeather(city);
      }, DEBOUNCE_DELAY);
    });

    elements.retryBtn.addEventListener("click", function () {
      if (lastRequestedCity) {
        loadWeather(lastRequestedCity);
      }
    });

    elements.unitToggleBtn.addEventListener("click", function () {
      currentUnit = currentUnit === "C" ? "F" : "C";
      elements.unitToggleBtn.textContent = `°${currentUnit}`;

      if (weatherCache) {
        renderWeather(weatherCache);
      }
    });
  }

  async function loadWeather(city) {
    if (!isValidCity(city)) return;

    const searchId = ++latestSearchId;
    lastRequestedCity = city;

    clearValidation();
    hideError();
    setLoading(true);
    setStatus(`Searching weather for ${city}...`);

    try {
      const location = await fetchGeocoding(city);

      // Requirement: if no city is found, show error state, do not throw.
      if (!location) {
        setLoading(false);
        showError(`No city found for "${city}". Try another city name.`);
        setStatus("City not found.");
        return;
      }

      const weatherData = await fetchWeather(location);

      // Ignore old search result if user already searched another city.
      if (searchId !== latestSearchId) return;

      const transformedData = transformWeatherData(location, weatherData);

      weatherCache = transformedData;
      renderWeather(transformedData);
      saveRecentSearch(transformedData.cityDisplayName);
      renderRecentSearches();

      setLoading(false);
      hideError();
      setStatus(`Weather loaded for ${transformedData.cityDisplayName}.`);

      // Requirement: after weather data is displayed, call WorldTimeAPI using jQuery.
      loadLocalTimeWithJQuery(transformedData.timezone);
    } catch (error) {
      if (searchId !== latestSearchId) return;

      setLoading(false);
      showError(error.message);
      setStatus("Failed to load weather data.");
      fallbackLocalTime();
    }
  }

  function isValidCity(city) {
    if (!city || city.length < 2) {
      showValidation("Please enter at least 2 characters before searching.");
      return false;
    }

    return true;
  }

  async function fetchGeocoding(city) {
    const url =
      "https://geocoding-api.open-meteo.com/v1/search" +
      `?name=${encodeURIComponent(city)}` +
      "&count=1" +
      "&language=en" +
      "&format=json";

    const data = await fetchJSON(url);

    if (!data.results || data.results.length === 0) {
      return null;
    }

    return data.results[0];
  }

  async function fetchWeather(location) {
    const params = new URLSearchParams({
      latitude: location.latitude,
      longitude: location.longitude,
      current_weather: "true",
      hourly: "temperature_2m,relativehumidity_2m,windspeed_10m",
      daily: "temperature_2m_max,temperature_2m_min,weathercode",
      timezone: "auto",
      forecast_days: "7",
    });

    const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;

    return await fetchJSON(url);
  }

  async function fetchJSON(url) {
    const controller = new AbortController();
    const timeoutId = setTimeout(function () {
      controller.abort();
    }, API_TIMEOUT);

    try {
      const response = await fetch(url, {
        signal: controller.signal,
      });

      // Requirement: handle HTTP errors explicitly.
      if (!response.ok) {
        throw new Error(`HTTP error ${response.status}: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      if (error.name === "AbortError") {
        throw new Error("Request timed out after 10 seconds. Please try again.");
      }

      throw new Error(error.message || "Network error. Please check your connection.");
    } finally {
      clearTimeout(timeoutId);
    }
  }

  function transformWeatherData(location, weatherData) {
    const current = weatherData.current_weather;
    const hourly = weatherData.hourly;
    const daily = weatherData.daily;

    const currentWeatherCode = current.weathercode;
    const currentWeather = getWeatherInfo(currentWeatherCode);

    const humidity = findClosestHourlyValue(
      hourly.time,
      hourly.relativehumidity_2m,
      current.time
    );

    const cityParts = [location.name, location.admin1, location.country].filter(Boolean);
    const cityDisplayName = cityParts.join(", ");

    return {
      cityDisplayName,
      timezone: location.timezone || weatherData.timezone || "",
      current: {
        temperatureC: current.temperature,
        windSpeed: current.windspeed,
        humidity,
        description: currentWeather.text,
        icon: currentWeather.icon,
      },
      forecast: daily.time.map(function (date, index) {
        const weather = getWeatherInfo(daily.weathercode[index]);

        return {
          date,
          dayName: formatDayName(date),
          icon: weather.icon,
          maxTempC: daily.temperature_2m_max[index],
          minTempC: daily.temperature_2m_min[index],
        };
      }),
    };
  }

  function findClosestHourlyValue(times, values, targetTime) {
    if (!times || !values || !targetTime) return "--";

    let closestIndex = 0;
    let smallestDifference = Infinity;
    const target = new Date(targetTime).getTime();

    times.forEach(function (time, index) {
      const difference = Math.abs(new Date(time).getTime() - target);

      if (difference < smallestDifference) {
        smallestDifference = difference;
        closestIndex = index;
      }
    });

    return values[closestIndex] ?? "--";
  }

  function getWeatherInfo(code) {
    return weatherCodeLookup[code] || {
      text: "Unknown weather",
      icon: "❔",
    };
  }

  function renderWeather(data) {
    elements.cityName.textContent = data.cityDisplayName;
    elements.weatherIcon.textContent = data.current.icon;
    elements.temperature.textContent = formatTemperature(data.current.temperatureC);
    elements.weatherDescription.textContent = data.current.description;
    elements.humidity.textContent =
      data.current.humidity === "--" ? "--" : `${Math.round(data.current.humidity)}%`;
    elements.windSpeed.textContent = `${Math.round(data.current.windSpeed)} km/h`;

    data.forecast.forEach(function (day, index) {
      const dayElement = document.getElementById(`day${index}`);
      const iconElement = document.getElementById(`icon${index}`);
      const tempElement = document.getElementById(`temp${index}`);

      if (!dayElement || !iconElement || !tempElement) return;

      dayElement.textContent = day.dayName;
      iconElement.textContent = day.icon;
      tempElement.textContent =
        `${formatTemperature(day.maxTempC)} / ${formatTemperature(day.minTempC)}`;
    });

    removeSkeletons();
  }

  function loadLocalTimeWithJQuery(timezone) {
    if (!timezone) {
      fallbackLocalTime();
      return;
    }

    elements.localTime.textContent = "Loading...";

    const safeTimezone = timezone
      .split("/")
      .map(encodeURIComponent)
      .join("/");

    const url = `https://worldtimeapi.org/api/timezone/${safeTimezone}`;

    $.getJSON(url)
      .done(function (data) {
        if (data && data.datetime) {
          elements.localTime.textContent = formatTime(data.datetime);
        } else {
          fallbackLocalTime();
        }
      })
      .fail(function () {
        fallbackLocalTime();
      })
      .always(function () {
        console.log("WorldTimeAPI request completed at:", new Date().toISOString());
      });
  }

  function fallbackLocalTime() {
    elements.localTime.textContent = formatTime(new Date());
  }

  function formatTemperature(tempC) {
    const value = currentUnit === "C" ? tempC : celsiusToFahrenheit(tempC);
    return `${Math.round(value)}°${currentUnit}`;
  }

  function celsiusToFahrenheit(celsius) {
    return celsius * 9 / 5 + 32;
  }

  function formatDayName(dateString) {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "short",
    }).format(new Date(dateString));
  }

  function formatTime(dateInput) {
    return new Intl.DateTimeFormat("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(dateInput));
  }

  function setLoading(isLoading) {
    elements.searchBtn.disabled = isLoading;
    elements.searchBtn.textContent = isLoading ? "Loading..." : "Search";

    if (isLoading) {
      addSkeletons();
      elements.localTime.textContent = "--:--";
    } else {
      removeSkeletons();
    }
  }

  function addSkeletons() {
    const skeletonIds = [
      "cityName",
      "weatherIcon",
      "temperature",
      "weatherDescription",
      "humidity",
      "windSpeed",
      "localTime",
      "day0",
      "icon0",
      "temp0",
      "day1",
      "icon1",
      "temp1",
      "day2",
      "icon2",
      "temp2",
      "day3",
      "icon3",
      "temp3",
      "day4",
      "icon4",
      "temp4",
      "day5",
      "icon5",
      "temp5",
      "day6",
      "icon6",
      "temp6",
    ];

    skeletonIds.forEach(function (id) {
      const element = document.getElementById(id);
      if (element) element.classList.add("skeleton");
    });
  }

  function removeSkeletons() {
    document.querySelectorAll(".skeleton").forEach(function (element) {
      element.classList.remove("skeleton");
    });
  }

  function showValidation(message) {
    elements.validationMessage.textContent = message;
  }

  function clearValidation() {
    elements.validationMessage.textContent = "";
  }

  function showError(message) {
    elements.errorMessage.textContent = message;
    elements.errorBanner.classList.remove("hidden");
  }

  function hideError() {
    elements.errorBanner.classList.add("hidden");
  }

  function setStatus(message) {
    elements.statusText.textContent = message;
  }

  function getRecentSearches() {
    const saved = localStorage.getItem("weathernow_recent_searches");

    if (!saved) return [];

    try {
      return JSON.parse(saved);
    } catch {
      return [];
    }
  }

  function saveRecentSearch(city) {
    const recent = getRecentSearches();

    const updated = [
      city,
      ...recent.filter(function (item) {
        return item.toLowerCase() !== city.toLowerCase();
      }),
    ].slice(0, MAX_RECENT_SEARCHES);

    localStorage.setItem("weathernow_recent_searches", JSON.stringify(updated));
  }

  function renderRecentSearches() {
    const recent = getRecentSearches();

    elements.recentSearches.innerHTML = "";

    if (recent.length === 0) {
      const emptyText = document.createElement("span");
      emptyText.className = "empty-recent";
      emptyText.textContent = "No recent searches yet.";
      elements.recentSearches.appendChild(emptyText);
      return;
    }

    recent.forEach(function (city) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip";
      chip.textContent = city;

      chip.addEventListener("click", function () {
        elements.cityInput.value = city;
        loadWeather(city);
      });

      elements.recentSearches.appendChild(chip);
    });
  }

  // jQuery document ready
  $(init);
})();