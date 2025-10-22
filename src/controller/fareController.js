import axios from 'axios';

const GEOAPIFY_API_KEY = process.env.GEOAPIFY_API_KEY;

// Convert meters to miles
const metersToMiles = (m) => m / 1609.34;

// Get location components (like county, state, country) using Geoapify
const getLocationComponents = async (address) => {
  const response = await axios.get(
    `https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(address)}&apiKey=${GEOAPIFY_API_KEY}`
  );

  if (!response.data.features || response.data.features.length === 0) return null;

  const result = response.data.features[0];
  const components = result.properties;

  return {
    country: components.country?.toLowerCase() || '',
    state: components.state?.toLowerCase() || '',
    county: components.county?.toLowerCase() || '',  // may be undefined in some cases
    lat: result.geometry.coordinates[1],
    lon: result.geometry.coordinates[0],
  };
};

// Calculate route distance using Geoapify Routing API
const getDistanceAndDuration = async (startCoords, endCoords) => {
  const { lat: startLat, lon: startLon } = startCoords;
  const { lat: endLat, lon: endLon } = endCoords;

  const url =
    `https://api.geoapify.com/v1/routing?waypoints=${startLat},${startLon}|${endLat},${endLon}&mode=drive&apiKey=${GEOAPIFY_API_KEY}`;
  const response = await axios.get(url);

  if (!response.data.features || response.data.features.length === 0) {
    throw new Error('No route found');
  }

  const route = response.data.features[0];
  const distanceMeters = route.properties?.distance;
  const durationSeconds = route.properties?.time;

  if (distanceMeters == null || durationSeconds == null) {
    throw new Error('Route data incomplete');
  }

  return { distanceMeters, durationSeconds };
};

// Main fare calculation controller
export const calculateFare = async (req, res) => {
  const { start, destination } = req.body;

  if (!start || !destination) {
    return res.status(400).json({ error: 'Start and destination are required' });
  }

  try {
    const now = new Date();
    const ukHour = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/London',
      hour: 'numeric',
      hour12: false
    }).format(now);

    const isDaytime = ukHour >= 6 && ukHour < 22;

    const [startDetails, endDetails] = await Promise.all([
      getLocationComponents(start),
      getLocationComponents(destination),
    ]);

    if (!startDetails || !endDetails) {
      return res
        .status(400)
        .json({ error: 'Could not geocode the addresses.' });
    }

    const {
      country: startCountry,
      state: startState,
      county: startCounty = '',  // default to empty string if undefined
    } = startDetails;
    const {
      country: endCountry,
      state: endState,
      county: endCounty = '',
    } = endDetails;

    // Normalize county/state/country strings for safe comparison
    const norm = (s) => (s || '').toLowerCase().trim();

    const inFife =
      norm(startCounty).includes('fife') && norm(endCounty).includes('fife');
    const inScotland =
      norm(startState).includes('scotland') || norm(endState).includes('scotland');
    const inUK =
      norm(startCountry) === 'united kingdom' && norm(endCountry) === 'united kingdom';

    const { distanceMeters, durationSeconds } = await getDistanceAndDuration(
      startDetails,
      endDetails
    );
    const distanceMiles = metersToMiles(distanceMeters);

    let stage, rate;
    if (inFife && isDaytime) {
      stage = 1;
      rate = 2.5;
    } else if (inScotland) {
      stage = 2;
      rate = 3.1;
    } else if (inUK) {
      stage = 3;
      rate = 3.1;
    } else {
      return res
        .status(400)
        .json({ error: 'Service is available only within the UK.' });
    }

    const fare = distanceMiles * rate;

    res.json({
      start,
      destination,
      rate: `£${rate.toFixed(2)} per mile`,
      distance: `${distanceMiles.toFixed(2)} miles`,
      duration: `${(durationSeconds / 60).toFixed(2)} mins`,
      estimatedFare: `£${fare.toFixed(2)}`,
      timeOfRequest: now.toISOString(),
    });
  } catch (error) {
    console.error('Fare Calculation Error:', error.message);
    res
      .status(500)
      .json({ error: error.message || 'Failed to calculate fare. Try again later.' });
  }
};

export const addressAutocomplete = async (req, res) => {
  const { text } = req.query;

  if (!text) {
    return res.status(400).json({ error: 'Query parameter "text" is required' });
  }

  try {
    const url = `https://api.geoapify.com/v1/geocode/autocomplete?text=${encodeURIComponent(text)}&limit=5&lang=en&filter=countrycode:gb&apiKey=${GEOAPIFY_API_KEY}`;
    const response = await axios.get(url);
    const suggestions = response.data.features.map((f) => ({
      country: f.properties.country,
      state: f.properties.state,
      county: f.properties.county,
      city: f.properties.city,
      formatted: f.properties.formatted,
      lat: f.geometry.coordinates[1],
      lon: f.geometry.coordinates[0],
    }));

    res.json(suggestions);
  } catch (error) {
    console.error('Autocomplete error:', error.message);
    res.status(500).json({ error: error.message || 'Failed to fetch address suggestions' });
  }
};

export const getRouteInfo = async (req, res) => {
  const { start, end } = req.body;

  if (!start || !end || !start.lat || !start.lon || !end.lat || !end.lon) {
    return res
      .status(400)
      .json({ error: 'Start and end coordinates are required' });
  }

  try {
    const url = `https://api.geoapify.com/v1/routing?waypoints=${start.lat},${start.lon}|${end.lat},${end.lon}&mode=drive&apiKey=${GEOAPIFY_API_KEY}`;
    const response = await axios.get(url);

    if (!response.data.features || response.data.features.length === 0) {
      return res.status(404).json({ error: 'Route not found' });
    }

    const route = response.data.features[0];
    const distance = route.properties?.distance;
    const time = route.properties?.time;
    const data=response.data

    if (distance == null || time == null) {
      return res
        .status(500)
        .json({ error: 'Incomplete route data received' });
    }

    res.json({data});
  } catch (error) {
    console.error('Routing error:', error.message);
    res
      .status(500)
      .json({ error: error.message || 'Failed to calculate route' });
  }
};