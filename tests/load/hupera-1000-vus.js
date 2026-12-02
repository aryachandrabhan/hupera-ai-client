import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = (__ENV.BASE_URL || 'https://hupera-ai.hatchable.site').replace(/\/$/, '');
const WORKSPACE_ID = __ENV.WORKSPACE_ID || 'd55b9614-1661-47e5-a69a-a5e0bd78529c';
const SHARD_VUS = Number(__ENV.SHARD_VUS || 100);

export const options = {
  scenarios: {
    active_users: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '80s', target: SHARD_VUS },
        { duration: '60s', target: SHARD_VUS },
        { duration: '10s', target: 0 }
      ],
      gracefulRampDown: '10s'
    }
  },
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<2500'],
    checks: ['rate>0.98']
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max']
};

export default function () {
  const home = http.get(`${BASE_URL}/`, {
    tags: { endpoint: 'homepage' },
    timeout: '20s'
  });
  check(home, {
    'homepage responds 2xx/3xx': (r) => r.status >= 200 && r.status < 400
  });

  const bookingPage = http.get(`${BASE_URL}/book.html?workspace=${WORKSPACE_ID}`, {
    tags: { endpoint: 'booking_page' },
    timeout: '20s'
  });
  check(bookingPage, {
    'booking page responds 2xx/3xx': (r) => r.status >= 200 && r.status < 400
  });

  const bookingApi = http.get(`${BASE_URL}/api/public-booking?workspace=${WORKSPACE_ID}`, {
    tags: { endpoint: 'booking_api_read' },
    timeout: '20s'
  });
  check(bookingApi, {
    'booking API returns 200': (r) => r.status === 200
  });

  // One initial page-load journey per user, then remain connected/active.
  // Ten independent runners × 100 VUs = 1,000 simultaneous users.
  sleep(120);
}

export function handleSummary(data) {
  return {
    'capacity-summary.json': JSON.stringify(data, null, 2)
  };
}
