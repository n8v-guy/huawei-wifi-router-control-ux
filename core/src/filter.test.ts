import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterDevices, nameWordSuggestions } from './filter.ts';
import { parseMac } from './types.ts';

const devices = [
  {
    mac: parseMac('AA:BB:CC:DD:EE:01'),
    name: 'Kitchen tablet',
    ip: '192.168.3.18',
  },
  {
    mac: parseMac('AA:BB:CC:DD:EE:02'),
    name: 'Unknown device',
    ip: '192.168.3.27',
  },
];

test('filters devices by name, MAC, or IP text', () => {
  assert.deepEqual(
    filterDevices(devices, { text: 'kitchen' }).map((d) => d.mac),
    ['AA:BB:CC:DD:EE:01'],
  );
  assert.deepEqual(
    filterDevices(devices, { text: 'KITCHEN' }).map((d) => d.mac),
    ['AA:BB:CC:DD:EE:01'],
  );
  assert.deepEqual(
    filterDevices(devices, { text: 'ee:02' }).map((d) => d.mac),
    ['AA:BB:CC:DD:EE:02'],
  );
  assert.deepEqual(
    filterDevices(devices, { text: '192.168.3.27' }).map((d) => d.mac),
    ['AA:BB:CC:DD:EE:02'],
  );
});

test('keeps only devices that match every search word', () => {
  const named = [
    { mac: parseMac('AA:BB:CC:DD:EE:11'), name: 'iPhone, Max', ip: '192.168.3.18' },
    { mac: parseMac('AA:BB:CC:DD:EE:12'), name: 'iPhone, Ira', ip: '192.168.3.19' },
    { mac: parseMac('AA:BB:CC:DD:EE:13'), name: 'MacBook, Max', ip: '192.168.3.57' },
    { mac: parseMac('AA:BB:CC:DD:EE:14'), name: 'Plug, home', ip: '192.168.3.15' },
  ];
  assert.deepEqual(
    filterDevices(named, { text: 'iPhone Max' }).map((d) => d.mac),
    ['AA:BB:CC:DD:EE:11'],
  );
  assert.deepEqual(
    filterDevices(named, { text: 'MAX iphone' }).map((d) => d.mac),
    ['AA:BB:CC:DD:EE:11'],
  );
  assert.deepEqual(
    filterDevices(named, { text: 'home Max' }).map((d) => d.mac),
    [],
  );
  assert.deepEqual(
    filterDevices(named, { text: 'Max' }).map((d) => d.mac),
    ['AA:BB:CC:DD:EE:11', 'AA:BB:CC:DD:EE:13'],
  );
});

test('ranks name words by case-insensitive frequency and prefers the winning form', () => {
  assert.deepEqual(nameWordSuggestions(['max', 'max', 'Max', 'Ira, home', 'MAX']), [
    { word: 'max', weight: 4 },
  ]);
  assert.deepEqual(nameWordSuggestions(['Kitchen tablet']), []);
  assert.deepEqual(nameWordSuggestions(['Max', 'max']), [{ word: 'max', weight: 2 }]);
  assert.deepEqual(nameWordSuggestions(['Max', 'Max', 'max']), [{ word: 'Max', weight: 3 }]);
});

test('keeps at most seven suggestions and drops a tied frequency at the cutoff', () => {
  const names = (word: string, count: number) => Array.from({ length: count }, () => word);
  const ranked = [
    ...names('a', 9),
    ...names('b', 8),
    ...names('c', 7),
    ...names('d', 6),
    ...names('e', 5),
    ...names('f', 4),
    ...names('g', 3),
    ...names('h', 2),
  ];
  assert.deepEqual(
    nameWordSuggestions(ranked).map((item) => item.word),
    ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
  );
  assert.deepEqual(
    nameWordSuggestions([...ranked.filter((name) => name !== 'g' && name !== 'h'), ...names('g', 2), ...names('h', 2), ...names('i', 2)]).map(
      (item) => item.word,
    ),
    ['a', 'b', 'c', 'd', 'e', 'f'],
  );
});

