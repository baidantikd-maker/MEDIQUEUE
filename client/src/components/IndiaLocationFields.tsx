import React, { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';

const LOCATION_API = 'https://lgd-json-api.vercel.app/api';

interface StateOption {
  code: string;
  name: string;
  localName?: string;
  type: 'S' | 'U';
}

interface CityOption {
  code: string;
  name: string;
  districtName?: string | null;
  stateCode: string;
  stateName: string;
  type?: string | null;
}

interface IndiaLocationFieldsProps {
  state: string;
  city: string;
  onChange: (state: string, city: string) => void;
}

async function fetchOptions<T>(url: string, signal: AbortSignal): Promise<T[]> {
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error('Location lookup is unavailable.');
  const payload = await response.json() as { data?: T[] };
  return payload.data ?? [];
}

export const IndiaLocationFields: React.FC<IndiaLocationFieldsProps> = ({ state, city, onChange }) => {
  const [states, setStates] = useState<StateOption[]>([]);
  const [stateQuery, setStateQuery] = useState(state);
  const [stateCode, setStateCode] = useState('');
  const [stateSuggestions, setStateSuggestions] = useState<StateOption[]>([]);
  const [cityQuery, setCityQuery] = useState(city);
  const [citySuggestions, setCitySuggestions] = useState<CityOption[]>([]);
  const [stateOpen, setStateOpen] = useState(false);
  const [cityOpen, setCityOpen] = useState(false);
  const [stateLoading, setStateLoading] = useState(false);
  const [cityLoading, setCityLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    fetchOptions<StateOption>(`${LOCATION_API}/states?limit=100`, controller.signal)
      .then(setStates)
      .catch((error: unknown) => {
        if (error instanceof Error && error.name !== 'AbortError') setLookupError('Could not load India’s location directory. Check your connection and try again.');
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (stateQuery.trim().length < 2) {
      setStateSuggestions([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setStateLoading(true);
      setLookupError('');
      try {
        const params = new URLSearchParams({ q: stateQuery.trim(), limit: '100' });
        const data = states.length
          ? states.filter((item) => item.name.toLowerCase().includes(stateQuery.trim().toLowerCase()) || item.localName?.toLowerCase().includes(stateQuery.trim().toLowerCase()))
          : await fetchOptions<StateOption>(`${LOCATION_API}/states?${params}`, controller.signal);
        setStateSuggestions(data.slice(0, 12));
      } catch (error) {
        if (error instanceof Error && error.name !== 'AbortError') setLookupError('Could not search states. Check your connection and try again.');
      } finally {
        setStateLoading(false);
      }
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [stateQuery, states]);

  useEffect(() => {
    if (!stateCode || cityQuery.trim().length < 2) {
      setCitySuggestions([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setCityLoading(true);
      setLookupError('');
      try {
        const params = new URLSearchParams({ q: cityQuery.trim(), stateCode, limit: '100' });
        const data = await fetchOptions<CityOption>(`${LOCATION_API}/cities?${params}`, controller.signal);
        setCitySuggestions(data.slice(0, 12));
      } catch (error) {
        if (error instanceof Error && error.name !== 'AbortError') setLookupError('Could not search cities. Check your connection and try again.');
      } finally {
        setCityLoading(false);
      }
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [cityQuery, stateCode]);

  const chooseState = (option: StateOption) => {
    setStateQuery(option.name);
    setStateCode(option.code);
    setStateOpen(false);
    setCityQuery('');
    setCityOpen(false);
    onChange(option.name, '');
  };

  const chooseCity = (option: CityOption) => {
    setCityQuery(option.name);
    setCityOpen(false);
    onChange(state, option.name);
  };

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="relative">
        <label htmlFor="account-state" className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-600">State / Union Territory</label>
        <div className="relative">
          <MapPin className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            id="account-state"
            required
            autoComplete="address-level1"
            value={stateQuery}
            onFocus={() => stateQuery.length >= 2 && setStateOpen(true)}
            onChange={(event) => {
              const value = event.target.value;
              setStateQuery(value);
              setStateCode('');
              setStateOpen(value.trim().length >= 2);
              setCityQuery('');
              onChange('', '');
            }}
            placeholder="Type 2 letters to search"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
            role="combobox"
            aria-expanded={stateOpen && stateSuggestions.length > 0}
            aria-controls="state-location-options"
            aria-autocomplete="list"
          />
        </div>
        {stateOpen && stateQuery.trim().length >= 2 && (
          <div id="state-location-options" role="listbox" className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
            {stateSuggestions.map((option) => <button key={option.code} type="button" role="option" onMouseDown={(event) => event.preventDefault()} onClick={() => chooseState(option)} className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-emerald-50"><span>{option.name}</span><span className="ml-3 text-[10px] font-semibold uppercase text-slate-400">{option.type === 'U' ? 'UT' : 'State'}</span></button>)}
            {stateLoading && <p className="px-3 py-2 text-xs text-slate-500">Searching states…</p>}
            {!stateLoading && stateSuggestions.length === 0 && <p className="px-3 py-2 text-xs text-slate-500">No matching states or Union Territories.</p>}
          </div>
        )}
      </div>

      <div className="relative">
        <label htmlFor="account-city" className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-600">City / Town</label>
        <div className="relative">
          <MapPin className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            id="account-city"
            required
            autoComplete="address-level2"
            disabled={!stateCode}
            value={cityQuery}
            onFocus={() => cityQuery.length >= 2 && setCityOpen(true)}
            onChange={(event) => {
              const value = event.target.value;
              setCityQuery(value);
              setCityOpen(value.trim().length >= 2);
              onChange(state, '');
            }}
            placeholder={stateCode ? 'Type 2 letters to search' : 'Choose a state first'}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-100"
            role="combobox"
            aria-expanded={cityOpen && citySuggestions.length > 0}
            aria-controls="city-location-options"
            aria-autocomplete="list"
          />
        </div>
        {cityOpen && stateCode && cityQuery.trim().length >= 2 && (
          <div id="city-location-options" role="listbox" className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
            {citySuggestions.map((option) => <button key={option.code} type="button" role="option" onMouseDown={(event) => event.preventDefault()} onClick={() => chooseCity(option)} className="w-full rounded-lg px-3 py-2 text-left hover:bg-emerald-50"><span className="block text-sm text-slate-700">{option.name}</span><span className="block text-[10px] text-slate-400">{[option.districtName, option.type].filter(Boolean).join(' · ')}</span></button>)}
            {cityLoading && <p className="px-3 py-2 text-xs text-slate-500">Searching cities and towns…</p>}
            {!cityLoading && citySuggestions.length === 0 && <p className="px-3 py-2 text-xs text-slate-500">No matching cities or towns in {state}.</p>}
          </div>
        )}
      </div>
      {lookupError && <p role="status" className="sm:col-span-2 text-xs text-rose-700">{lookupError}</p>}
      <p className="sm:col-span-2 -mt-2 text-[10px] text-slate-400">Location directory includes Indian States, Union Territories, cities, and towns listed in the Government of India Local Government Directory.</p>
    </div>
  );
};
