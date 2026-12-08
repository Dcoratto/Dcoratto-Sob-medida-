import React, { useState, useEffect } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, orderBy, query, selectFields, setDoc, updateDoc } from '../lib/firestore';
import { db } from '../lib/firestore';
import { useSettings, DEFAULT_SETTINGS } from '../hooks/useSettings';
import {ensureCityRule, sanitizeLocationPricingConfig, sanitizeQuoteComplexityOptions} from '../lib/locationPricing';
import { useAuth } from '../contexts/AuthContext';
import { Save, Plus, Trash2, Building, Phone, Mail, MapPin, Calculator, CreditCard, Scissors, Pencil } from 'lucide-react';
import { cn } from '../lib/utils';
import { motion } from 'motion/react';
import { CondominiumRule, QuoteComplexityOption, QuoteLocationPricingConfig, SupplierContact } from '../types';
import {clearDraft, loadDraftMeta, saveDraft} from '../lib/draftStorage';
import {DraftNotice} from '../components/DraftNotice';
import {DraftAutosaveStatus} from '../components/DraftAutosaveStatus';
import {CurrencyInput, NumericInput, PercentageInput} from '../components/inputs/NumericInput';

export type SettingsAdminModule =
  | 'all'
  | 'company'
  | 'production'
  | 'payment'
  | 'catalog'
  | 'suppliers'
  | 'condominiums';

type SettingsPageProps = {
  module?: SettingsAdminModule;
  embedded?: boolean;
};

const settingsModuleCopy: Record<SettingsAdminModule, {title: string; description: string}> = {
  all: {
    title: 'Configurações',
    description: 'Gerencie os dados da empresa e valores padrão do sistema.',
  },
  company: {
    title: 'Dados da Empresa',
    description: 'Informações institucionais usadas nos orçamentos e documentos.',
  },
  production: {
    title: 'Mão de Obra e Produção',
    description: 'Parâmetros de produção, medidas, recortes e serviços adicionais.',
  },
  payment: {
    title: 'Formas de Pagamento',
    description: 'Condições, ajustes e opções exibidas nos orçamentos.',
  },
  catalog: {
    title: 'Catálogo de Chapas',
    description: 'Opções de materiais, categorias, espessuras, acabamentos e cores.',
  },
  suppliers: {
    title: 'Fornecedores',
    description: 'Cadastros usados pelo catálogo de chapas e compras.',
  },
  condominiums: {
    title: 'Condomínios e Regras',
    description: 'Regras operacionais por condomínio, cidade e horários permitidos.',
  },
};

export const SettingsPage: React.FC<SettingsPageProps> = ({module = 'all', embedded = false}) => {
  const { settings: currentSettings, loading } = useSettings();
  const { isAdmin } = useAuth();
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [supplierSaving, setSupplierSaving] = useState(false);
  const [supplierFeedback, setSupplierFeedback] = useState('');
  const [materialCatalogSaving, setMaterialCatalogSaving] = useState(false);
  const [materialCatalogFeedback, setMaterialCatalogFeedback] = useState('');
  const [condominiums, setCondominiums] = useState<CondominiumRule[]>([]);
  const lastPersistedSettingsRef = React.useRef('');
  const settingsWriteInFlightRef = React.useRef(false);
  const failedSettingsSaveRef = React.useRef('');
  const suppressNextAutosaveRef = React.useRef(false);
  const [editingCondominium, setEditingCondominium] = useState<CondominiumRule | null>(null);
  const [condoName, setCondoName] = useState('');
  const [condoCity, setCondoCity] = useState('');
  const [condoAddressMode, setCondoAddressMode] = useState<CondominiumRule['addressMode']>('street');
  const [workStartHour, setWorkStartHour] = useState('08:00');
  const [workEndHour, setWorkEndHour] = useState('17:00');
  const [allowedWeekdays, setAllowedWeekdays] = useState<number[]>([0, 1, 2, 3, 4]);
  const [blockNationalHolidays, setBlockNationalHolidays] = useState(true);
  const [blockCityHolidays, setBlockCityHolidays] = useState(true);
  const [condoNotes, setCondoNotes] = useState('');
  const [condoDraftRecovered, setCondoDraftRecovered] = useState(false);
  const [condoDraftSavedAt, setCondoDraftSavedAt] = useState<string | null>(null);
  const condoDraftLoadedRef = React.useRef(false);
  const settingsHydratedRef = React.useRef(false);
  const condoDraftKey = `settings-condo-draft`;
  type MaterialCatalogListField = Exclude<keyof typeof settings.materialCatalog, 'suppliers'>;
  const createSupplierId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const showModule = (target: SettingsAdminModule) => module === 'all' || module === target;

  useEffect(() => {
    const unsubscribe = onSnapshot(query(
      collection(db, 'condominiums'),
      selectFields('name', 'city', 'addressMode', 'workStartHour', 'workEndHour', 'allowedWeekdays', 'blockNationalHolidays', 'blockCityHolidays', 'notes'),
      orderBy('name', 'asc'),
    ), (snapshot) => {
      setCondominiums(snapshot.docs.map((item) => ({id: item.id, ...item.data()} as CondominiumRule)));
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (editingCondominium || condoDraftLoadedRef.current) return;
    const {data: draft, savedAt} = loadDraftMeta<{
      condoName: string;
      condoCity: string;
      condoAddressMode: CondominiumRule['addressMode'];
      workStartHour: string;
      workEndHour: string;
      allowedWeekdays: number[];
      blockNationalHolidays: boolean;
      blockCityHolidays: boolean;
      condoNotes: string;
    }>(condoDraftKey);
    if (draft) {
      setCondoName(draft.condoName || '');
      setCondoCity(draft.condoCity || '');
      setCondoAddressMode(draft.condoAddressMode || 'street');
      setWorkStartHour(draft.workStartHour || '08:00');
      setWorkEndHour(draft.workEndHour || '17:00');
      setAllowedWeekdays(Array.isArray(draft.allowedWeekdays) ? draft.allowedWeekdays : [0, 1, 2, 3, 4]);
      setBlockNationalHolidays(typeof draft.blockNationalHolidays === 'boolean' ? draft.blockNationalHolidays : true);
      setBlockCityHolidays(typeof draft.blockCityHolidays === 'boolean' ? draft.blockCityHolidays : true);
      setCondoNotes(draft.condoNotes || '');
      setCondoDraftRecovered(true);
      setCondoDraftSavedAt(savedAt);
    } else {
      setCondoDraftRecovered(false);
      setCondoDraftSavedAt(null);
    }
    condoDraftLoadedRef.current = true;
  }, [condoDraftKey, editingCondominium]);

  useEffect(() => {
    if (!condoDraftLoadedRef.current || editingCondominium) return;
    const savedAt = saveDraft(condoDraftKey, {
      condoName,
      condoCity,
      condoAddressMode,
      workStartHour,
      workEndHour,
      allowedWeekdays,
      blockNationalHolidays,
      blockCityHolidays,
      condoNotes,
    });
    if (savedAt) setCondoDraftSavedAt(savedAt);
  }, [allowedWeekdays, blockCityHolidays, blockNationalHolidays, condoAddressMode, condoCity, condoDraftKey, condoName, condoNotes, editingCondominium, workEndHour, workStartHour]);

  const buildPersistedSettings = (sourceSettings = settings) => {
    const sanitizedPaymentMethods = sourceSettings.paymentMethods
      .map((method) => ({name: method.name.trim(), adjustment: Number(method.adjustment) || 0}))
      .filter((method) => method.name);
    const laborMinimumByRegion = {
      altoTiete: Math.max(0, Number(sourceSettings.laborMinimumByRegion?.altoTiete || 0)),
      saoPaulo: Math.max(0, Number(sourceSettings.laborMinimumByRegion?.saoPaulo || 0)),
    };
    const sanitizedSuppliers = sourceSettings.materialCatalog.suppliers
      .map((supplier) => ({
        id: supplier.id?.trim() || `${supplier.name.trim()}-${supplier.whatsapp?.trim() || supplier.city?.trim() || 'supplier'}`,
        name: supplier.name.trim(),
        whatsapp: supplier.whatsapp?.trim() || '',
        contactName: supplier.contactName?.trim() || '',
        city: supplier.city?.trim() || '',
        notes: supplier.notes?.trim() || '',
      }))
      .filter((supplier) => supplier.name)
      .sort((a, b) => a.name.localeCompare(b.name));

    return {
      ...sourceSettings,
      laborMinimumByRegion,
      laborPricing: sanitizeLocationPricingConfig(sourceSettings.laborPricing, 'linear'),
      deliveryPricing: sanitizeLocationPricingConfig(sourceSettings.deliveryPricing, 'location'),
      quoteComplexityOptions: sanitizeQuoteComplexityOptions(sourceSettings.quoteComplexityOptions),
      paymentMethods: sanitizedPaymentMethods.length ? sanitizedPaymentMethods : DEFAULT_SETTINGS.paymentMethods,
      materialCatalog: {
        ...sourceSettings.materialCatalog,
        materialCategories: (sourceSettings.materialCatalog.materialCategories || [])
          .map((item) => item.trim())
          .filter(Boolean)
          .sort((a, b) => a.localeCompare(b, 'pt-BR', {sensitivity: 'base'})),
        materialLines: (sourceSettings.materialCatalog.materialLines || [])
          .map((item) => item.trim())
          .filter(Boolean)
          .sort((a, b) => a.localeCompare(b, 'pt-BR', {sensitivity: 'base'})),
        materialTypes: (sourceSettings.materialCatalog.materialTypes || [])
          .map((item) => item.trim())
          .filter(Boolean),
        naturalThicknesses: (sourceSettings.materialCatalog.naturalThicknesses || [])
          .map((item) => item.trim())
          .filter(Boolean),
        slabThicknesses: (sourceSettings.materialCatalog.slabThicknesses || [])
          .map((item) => item.trim())
          .filter(Boolean),
        textures: (sourceSettings.materialCatalog.textures || [])
          .map((item) => item.trim())
          .filter(Boolean),
        suppliers: sanitizedSuppliers,
      },
    };
  };

  const writeSettingsChanges = async (nextSettings: typeof settings) => {
    const persistedSettings = JSON.parse(lastPersistedSettingsRef.current || '{}') as Record<string, unknown>;
    const changes = Object.fromEntries(Object.entries(nextSettings).filter(([key, value]) =>
      JSON.stringify(value) !== JSON.stringify(persistedSettings[key]),
    ));
    if (Object.keys(changes).length) {
      await setDoc(doc(db, 'settings', 'global'), changes, {merge: true});
    }
  };

  const updateLocationPricing = (
    field: 'laborPricing' | 'deliveryPricing',
    updater: (current: QuoteLocationPricingConfig) => QuoteLocationPricingConfig,
  ) => {
    const nextSettings = {
      ...settings,
      [field]: updater(settings[field]),
    };
    setSettings(nextSettings);
    return nextSettings;
  };

  const addLocationCityRule = (field: 'laborPricing' | 'deliveryPricing') => {
    updateLocationPricing(field, (current) => ({
      ...current,
      cityRules: [
        ...(current.cityRules || []),
        ensureCityRule({city: '', amount: 0, districts: []}),
      ],
    }));
  };

  const updateLocationCityRule = (
    field: 'laborPricing' | 'deliveryPricing',
    index: number,
    patch: Partial<QuoteLocationPricingConfig['cityRules'][number]>,
  ) => {
    updateLocationPricing(field, (current) => ({
      ...current,
      cityRules: (current.cityRules || []).map((cityRule, cityIndex) => cityIndex === index ? {...cityRule, ...patch} : cityRule),
    }));
  };

  const removeLocationCityRule = (field: 'laborPricing' | 'deliveryPricing', index: number) => {
    updateLocationPricing(field, (current) => ({
      ...current,
      cityRules: (current.cityRules || []).filter((_, cityIndex) => cityIndex !== index),
    }));
  };

  const addLocationDistrictRule = (field: 'laborPricing' | 'deliveryPricing', cityIndex: number) => {
    updateLocationPricing(field, (current) => ({
      ...current,
      cityRules: (current.cityRules || []).map((cityRule, currentCityIndex) => currentCityIndex === cityIndex ? {
        ...cityRule,
        districts: [
          ...(cityRule.districts || []),
          {id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, district: '', amount: 0, active: true},
        ],
      } : cityRule),
    }));
  };

  const updateLocationDistrictRule = (
    field: 'laborPricing' | 'deliveryPricing',
    cityIndex: number,
    districtIndex: number,
    patch: Partial<QuoteLocationPricingConfig['cityRules'][number]['districts'][number]>,
  ) => {
    updateLocationPricing(field, (current) => ({
      ...current,
      cityRules: (current.cityRules || []).map((cityRule, currentCityIndex) => currentCityIndex === cityIndex ? {
        ...cityRule,
        districts: (cityRule.districts || []).map((districtRule, currentDistrictIndex) => currentDistrictIndex === districtIndex ? {...districtRule, ...patch} : districtRule),
      } : cityRule),
    }));
  };

  const removeLocationDistrictRule = (field: 'laborPricing' | 'deliveryPricing', cityIndex: number, districtIndex: number) => {
    updateLocationPricing(field, (current) => ({
      ...current,
      cityRules: (current.cityRules || []).map((cityRule, currentCityIndex) => currentCityIndex === cityIndex ? {
        ...cityRule,
        districts: (cityRule.districts || []).filter((_, currentDistrictIndex) => currentDistrictIndex !== districtIndex),
      } : cityRule),
    }));
  };

  const addComplexityOption = () => {
    setSettings({
      ...settings,
      quoteComplexityOptions: [
        ...(settings.quoteComplexityOptions || []),
        {
          key: `opcao-${Date.now()}`,
          label: 'Nova complexidade',
          percent: 0,
          active: true,
          sortOrder: (settings.quoteComplexityOptions || []).length,
        },
      ],
    });
  };

  const updateComplexityOption = (index: number, patch: Partial<QuoteComplexityOption>) => {
    setSettings({
      ...settings,
      quoteComplexityOptions: (settings.quoteComplexityOptions || []).map((option, optionIndex) => optionIndex === index ? {...option, ...patch} : option),
    });
  };

  const removeComplexityOption = (index: number) => {
    setSettings({
      ...settings,
      quoteComplexityOptions: (settings.quoteComplexityOptions || []).filter((_, optionIndex) => optionIndex !== index),
    });
  };

  useEffect(() => {
    if (!currentSettings) return;

    const incomingSerialized = JSON.stringify(buildPersistedSettings(currentSettings));
    const localSerialized = JSON.stringify(buildPersistedSettings(settings));
    const hasPendingLocalChanges = settingsHydratedRef.current && localSerialized !== lastPersistedSettingsRef.current;

    if (hasPendingLocalChanges || settingsWriteInFlightRef.current) return;

    setSettings(currentSettings);
    lastPersistedSettingsRef.current = incomingSerialized;
    settingsHydratedRef.current = true;
  }, [currentSettings]);

  const persistEditedSettings = async (nextSettings: typeof settings, showError: boolean) => {
    if (settingsWriteInFlightRef.current) return;
    const serialized = JSON.stringify(nextSettings);
    settingsWriteInFlightRef.current = true;
    setSaving(true);
    try {
      await writeSettingsChanges(nextSettings);
      lastPersistedSettingsRef.current = serialized;
      failedSettingsSaveRef.current = '';
      if (showError) {
        setSettings((current) => JSON.stringify(buildPersistedSettings(current)) === serialized ? nextSettings : current);
      }
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
    } catch (err) {
      failedSettingsSaveRef.current = serialized;
      console.error('Erro ao salvar configurações:', err);
      if (showError) window.alert('Não foi possível salvar as configurações agora. Tente novamente em instantes.');
    } finally {
      settingsWriteInFlightRef.current = false;
      setSaving(false);
    }
  };

  const handleSave = async () => {
    if (isAdmin) await persistEditedSettings(buildPersistedSettings(), true);
  };

  const addPaymentMethod = () => {
    setSettings({
      ...settings,
      paymentMethods: [...settings.paymentMethods, {name: '', adjustment: 0}],
    });
  };

  const removePaymentMethod = (index: number) => {
    setSettings({
      ...settings,
      paymentMethods: settings.paymentMethods.filter((_, methodIndex) => methodIndex !== index),
    });
  };

  const addSupplier = async (supplier: SupplierContact) => {
    const normalizedName = supplier.name.trim();
    if (!normalizedName || !isAdmin || supplierSaving) return false;
    const nextSupplier = {
      id: supplier.id || createSupplierId(),
      name: normalizedName,
      whatsapp: supplier.whatsapp?.trim() || '',
      contactName: supplier.contactName?.trim() || '',
      city: supplier.city?.trim() || '',
      notes: supplier.notes?.trim() || '',
    };

    const nextSettings = {
      ...settings,
      materialCatalog: {
        ...settings.materialCatalog,
        suppliers: [
          ...settings.materialCatalog.suppliers.filter((item) => item.id !== nextSupplier.id),
          nextSupplier,
        ].sort((a, b) => a.name.localeCompare(b.name)),
      },
    };

    setSupplierSaving(true);
    setSupplierFeedback('');
    suppressNextAutosaveRef.current = true;
    try {
      await writeSettingsChanges(nextSettings);
      setSettings(nextSettings);
      lastPersistedSettingsRef.current = JSON.stringify(buildPersistedSettings(nextSettings));
      setSupplierFeedback('Fornecedor salvo com sucesso.');
      setTimeout(() => setSupplierFeedback(''), 3000);
      return true;
    } catch (err) {
      console.error(err);
      setSupplierFeedback('Não foi possível salvar o fornecedor.');
      return false;
    } finally {
      setSupplierSaving(false);
    }
  };

  const removeSupplier = async (supplierId: string) => {
    if (!isAdmin || supplierSaving || !supplierId) return;
    const nextSettings = {
      ...settings,
      materialCatalog: {
        ...settings.materialCatalog,
        suppliers: settings.materialCatalog.suppliers.filter((supplier) => supplier.id !== supplierId),
      },
    };

    setSupplierSaving(true);
    setSupplierFeedback('');
    suppressNextAutosaveRef.current = true;
    try {
      await writeSettingsChanges(nextSettings);
      setSettings(nextSettings);
      lastPersistedSettingsRef.current = JSON.stringify(buildPersistedSettings(nextSettings));
      setSupplierFeedback('Fornecedor removido com sucesso.');
      setTimeout(() => setSupplierFeedback(''), 3000);
    } catch (err) {
      console.error(err);
      setSupplierFeedback('Não foi possível remover o fornecedor.');
    } finally {
      setSupplierSaving(false);
    }
  };

  const updateMaterialCatalogList = (
    field: MaterialCatalogListField,
    updater: (current: string[]) => string[],
  ) => {
    const nextSettings = {
      ...settings,
      materialCatalog: {
        ...settings.materialCatalog,
        [field]: updater(settings.materialCatalog[field] || []),
      },
    };
    setSettings(nextSettings);
    return nextSettings;
  };

  const persistMaterialCatalogSettings = async (nextSettings: typeof settings, successMessage: string) => {
    if (!isAdmin || materialCatalogSaving) return false;

    setMaterialCatalogSaving(true);
    setMaterialCatalogFeedback('');
    suppressNextAutosaveRef.current = true;
    try {
      const persistedSettings = buildPersistedSettings(nextSettings);
      await writeSettingsChanges(persistedSettings);
      setSettings(persistedSettings);
      lastPersistedSettingsRef.current = JSON.stringify(persistedSettings);
      setMaterialCatalogFeedback(successMessage);
      setTimeout(() => setMaterialCatalogFeedback(''), 3000);
      return true;
    } catch (err) {
      console.error(err);
      setMaterialCatalogFeedback('Não foi possível salvar o catálogo de chapas.');
      return false;
    } finally {
      setMaterialCatalogSaving(false);
    }
  };

  const addMaterialCatalogValue = async (field: MaterialCatalogListField, value: string) => {
    const normalized = value.trim();
    if (!normalized) return false;
    const nextSettings = updateMaterialCatalogList(field, (current) => current.includes(normalized) ? current : [...current, normalized]);
    return persistMaterialCatalogSettings(nextSettings, 'Catálogo de chapas atualizado com sucesso.');
  };

  const removeMaterialCatalogValue = async (field: MaterialCatalogListField, value: string) => {
    const nextSettings = updateMaterialCatalogList(field, (current) => current.filter((item) => item !== value));
    return persistMaterialCatalogSettings(nextSettings, 'Catálogo de chapas atualizado com sucesso.');
  };

  const resetCondoForm = () => {
    condoDraftLoadedRef.current = true;
    setCondoDraftRecovered(false);
    setCondoDraftSavedAt(null);
    setEditingCondominium(null);
    setCondoName('');
    setCondoCity('');
    setCondoAddressMode('street');
    setWorkStartHour('08:00');
    setWorkEndHour('17:00');
    setAllowedWeekdays([0, 1, 2, 3, 4]);
    setBlockNationalHolidays(true);
    setBlockCityHolidays(true);
    setCondoNotes('');
    clearDraft(condoDraftKey);
  };

  const saveCondominium = async (e: React.FormEvent) => {
    e.preventDefault();
    const data = {
      name: condoName.trim(),
      city: condoCity.trim(),
      addressMode: condoAddressMode || 'street',
      allowedWeekdays,
      workStartHour,
      workEndHour,
      blockNationalHolidays,
      blockCityHolidays,
      notes: condoNotes.trim(),
    };
    try {
      if (editingCondominium) {
        await updateDoc(doc(db, 'condominiums', editingCondominium.id), data);
      } else {
        await addDoc(collection(db, 'condominiums'), data);
      }
      resetCondoForm();
    } catch (error) {
      console.error('Erro ao salvar condomínio:', error);
      window.alert('Não foi possível salvar este condomínio agora. Tente novamente em instantes.');
    }
  };

  const removeCondominium = async (id: string) => {
    const confirmed = window.confirm('Excluir este condomínio?');
    if (!confirmed) return;
    await deleteDoc(doc(db, 'condominiums', id));
    if (editingCondominium?.id === id) resetCondoForm();
  };

  const toggleWeekday = (weekday: number) => {
    setAllowedWeekdays((current) => (
      current.includes(weekday) ?current.filter((item) => item !== weekday) : [...current, weekday].sort((a, b) => a - b)
    ));
  };

  useEffect(() => {
    if (!isAdmin || loading || saving) return;
    if (suppressNextAutosaveRef.current) {
      suppressNextAutosaveRef.current = false;
      return;
    }

    const persistedSettings = buildPersistedSettings(settings);
    const serialized = JSON.stringify(persistedSettings);
    if (serialized === lastPersistedSettingsRef.current || serialized === failedSettingsSaveRef.current) return;

    const timeoutId = window.setTimeout(() => {
      void persistEditedSettings(persistedSettings, false);
    }, 700);

    return () => window.clearTimeout(timeoutId);
  }, [isAdmin, loading, saving, settings]);

  if (loading) return <div>Carregando...</div>;

  const moduleCopy = settingsModuleCopy[module];
  const saveButton = (
    <button
      onClick={handleSave}
      disabled={saving || !isAdmin}
      className={cn(
        "flex items-center gap-2 px-6 py-3 rounded-2xl font-semibold transition-all shadow-lg active:scale-95 disabled:opacity-50",
        success ?"bg-green-600 text-white shadow-green-200" : "bg-brand-primary text-[#3F3A34] shadow-brand-primary/20"
      )}
    >
      {saving ?(
        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
      ) : (
        <>
          <Save className="w-5 h-5" />
          {success ?'Salvo!' : 'Salvar Alterações'}
        </>
      )}
    </button>
  );

  return (
    <div className="w-full space-y-6 pb-4">
      {embedded ? (
        <div className="flex justify-end">
          {saveButton}
        </div>
      ) : (
        <header className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-3xl font-display font-bold text-slate-900 tracking-tight">{moduleCopy.title}</h1>
            <p className="text-slate-500 mt-1">{moduleCopy.description}</p>
          </div>
          {saveButton}
        </header>
      )}

      <div className={cn("grid grid-cols-1 gap-6 text-sm", module === 'all' && "xl:grid-cols-3")}>
        {/* Empresa */}
        {showModule('company') && (
        <section className="bg-white p-6 rounded-[24px] border border-slate-100 shadow-sm space-y-6">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-50">
            <div className="w-10 h-10 bg-brand-primary/10 rounded-xl flex items-center justify-center text-brand-primary">
              <Building className="w-5 h-5" />
            </div>
            <h2 className="font-display font-bold text-lg text-slate-800">Dados da Empresa</h2>
          </div>
          
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-slate-500 font-medium">Nome da Marmoraria</label>
              <input
                type="text"
                value={settings.companyName}
                onChange={(e) => setSettings({ ...settings, companyName: e.target.value })}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-medium"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-slate-500 font-medium">Telefone</label>
                <input
                  type="text"
                  value={settings.phone}
                  onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-slate-500 font-medium">E-mail</label>
                <input
                  type="email"
                  value={settings.email}
                  onChange={(e) => setSettings({ ...settings, email: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-medium"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-slate-500 font-medium">Endereço</label>
              <textarea
                value={settings.address}
                onChange={(e) => setSettings({ ...settings, address: e.target.value })}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-medium min-h-[80px]"
              />
            </div>
          </div>
        </section>
        )}

        {/* Padrões Financeiros e Medidas */}
        {showModule('production') && (
        <>
        <section className="bg-white p-6 rounded-[24px] border border-slate-100 shadow-sm space-y-6 xl:col-span-2">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-50">
            <div className="w-10 h-10 bg-brand-primary/10 rounded-xl flex items-center justify-center text-brand-primary">
              <Calculator className="w-5 h-5" />
            </div>
            <h2 className="font-display font-bold text-lg text-slate-800">Valores e Medidas</h2>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-slate-500 font-medium">Mao de obra (m linear)</label>
                <CurrencyInput
                  value={settings.laborRatePerLinearMeter}
                  onValueChange={(value) => setSettings((current) => ({...current, laborRatePerLinearMeter: value}))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-slate-500 font-medium">Validade Padrao (dias)</label>
                <NumericInput
                  value={settings.defaultValidity}
                  onValueChange={(value) => setSettings({ ...settings, defaultValidity: value })}
                  decimals={0}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-medium"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Mínimo mão de obra Alto Tietê</label>
                <CurrencyInput
                  value={settings.laborMinimumByRegion?.altoTiete || 0}
                  onValueChange={(value) => setSettings({
                    ...settings,
                    laborMinimumByRegion: {
                      ...settings.laborMinimumByRegion,
                      altoTiete: value,
                    },
                  })}
                  className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Mínimo mão de obra São Paulo</label>
                <CurrencyInput
                  value={settings.laborMinimumByRegion?.saoPaulo || 0}
                  onValueChange={(value) => setSettings({
                    ...settings,
                    laborMinimumByRegion: {
                      ...settings.laborMinimumByRegion,
                      saoPaulo: value,
                    },
                  })}
                  className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-medium"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Altura Frontao</label>
                <NumericInput
                  value={settings.defaultFrontonHeight}
                  onValueChange={(value) => setSettings({ ...settings, defaultFrontonHeight: value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2 py-2 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-semibold"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Altura Saia</label>
                <NumericInput
                  value={settings.defaultSkirtHeight}
                  onValueChange={(value) => setSettings({ ...settings, defaultSkirtHeight: value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2 py-2 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-semibold"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Altura Virada</label>
                <NumericInput
                  value={settings.defaultTurnHeight}
                  onValueChange={(value) => setSettings({ ...settings, defaultTurnHeight: value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2 py-2 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-semibold"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-slate-50 space-y-3">
              <h3 className="font-bold text-slate-700">Valores de Recortes</h3>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase">Cooktop</span>
                  <CurrencyInput
                    value={settings.cutoutPrices.cooktop}
                    onValueChange={(value) => setSettings({ ...settings, cutoutPrices: { ...settings.cutoutPrices, cooktop: value } })}
                    className="w-full bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 outline-none focus:bg-white transition-all"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase">Cuba Embutir</span>
                  <CurrencyInput
                    value={settings.cutoutPrices.sinkUnder}
                    onValueChange={(value) => setSettings({ ...settings, cutoutPrices: { ...settings.cutoutPrices, sinkUnder: value } })}
                    className="w-full bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 outline-none focus:bg-white transition-all"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase">Cuba Sobrepor</span>
                  <CurrencyInput
                    value={settings.cutoutPrices.sinkOver}
                    onValueChange={(value) => setSettings({ ...settings, cutoutPrices: { ...settings.cutoutPrices, sinkOver: value } })}
                    className="w-full bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 outline-none focus:bg-white transition-all"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase">Furacao Torneira</span>
                  <CurrencyInput
                    value={settings.cutoutPrices.faucetHole || 0}
                    onValueChange={(value) => setSettings({ ...settings, cutoutPrices: { ...settings.cutoutPrices, faucetHole: value } })}
                    className="w-full bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 outline-none focus:bg-white transition-all"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase">Lixeira Embutir</span>
                  <CurrencyInput
                    value={settings.cutoutPrices.trashBinCutout || 0}
                    onValueChange={(value) => setSettings({ ...settings, cutoutPrices: { ...settings.cutoutPrices, trashBinCutout: value } })}
                    className="w-full bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 outline-none focus:bg-white transition-all"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase">Torre de Tomada</span>
                  <CurrencyInput
                    value={settings.cutoutPrices.popUpTowerCutout || 0}
                    onValueChange={(value) => setSettings({ ...settings, cutoutPrices: { ...settings.cutoutPrices, popUpTowerCutout: value } })}
                    className="w-full bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 outline-none focus:bg-white transition-all"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase">Rebaixo Americano</span>
                  <CurrencyInput
                    value={settings.cutoutPrices.wetAreaAmericanRecess || 0}
                    onValueChange={(value) => setSettings({ ...settings, cutoutPrices: { ...settings.cutoutPrices, wetAreaAmericanRecess: value } })}
                    className="w-full bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 outline-none focus:bg-white transition-all"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400 uppercase">Rebaixo Italiano</span>
                  <CurrencyInput
                    value={settings.cutoutPrices.wetAreaItalianRecess || 0}
                    onValueChange={(value) => setSettings({ ...settings, cutoutPrices: { ...settings.cutoutPrices, wetAreaItalianRecess: value } })}
                    className="w-full bg-slate-50 border border-slate-100 rounded-lg px-3 py-2 outline-none focus:bg-white transition-all"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="bg-white p-6 rounded-[24px] border border-slate-100 shadow-sm space-y-6 xl:col-span-2">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-50">
            <div className="w-10 h-10 bg-brand-primary/10 rounded-xl flex items-center justify-center text-brand-primary">
              <MapPin className="w-5 h-5" />
            </div>
            <h2 className="font-display font-bold text-lg text-slate-800">Precificação por localização</h2>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            {([
              {
                key: 'laborPricing' as const,
                title: 'Mão de obra',
                description: 'Defina modo linear legado, valor fixo ou regra por cidade e bairro.',
              },
              {
                key: 'deliveryPricing' as const,
                title: 'Taxa de entrega',
                description: 'Aplicação automática por bairro, cidade e valor padrão.',
              },
            ]).map((section) => (
              <div key={section.key} className="space-y-4 rounded-[24px] border border-slate-100 bg-slate-50/70 p-4">
                <div>
                  <h3 className="font-display font-bold text-base text-slate-800">{section.title}</h3>
                  <p className="mt-1 text-xs text-slate-500">{section.description}</p>
                </div>

                {section.key === 'laborPricing' && (
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Modo</label>
                    <select
                      value={settings.laborPricing.mode || 'linear'}
                      onChange={(e) => updateLocationPricing('laborPricing', (current) => ({...current, mode: e.target.value as QuoteLocationPricingConfig['mode']}))}
                      className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20"
                    >
                      <option value="linear">Linear legado</option>
                      <option value="fixed">Valor fixo</option>
                      <option value="location">Por localização</option>
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Valor padrão</label>
                    <CurrencyInput
                      value={settings[section.key].defaultAmount || 0}
                      onValueChange={(value) => updateLocationPricing(section.key, (current) => ({...current, defaultAmount: value}))}
                      className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Valor fixo</label>
                    <CurrencyInput
                      value={settings[section.key].fixedAmount || 0}
                      onValueChange={(value) => updateLocationPricing(section.key, (current) => ({...current, fixedAmount: value}))}
                      className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20"
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  {(settings[section.key].cityRules || []).map((cityRule, cityIndex) => (
                    <div key={cityRule.id || cityIndex} className="rounded-2xl border border-slate-100 bg-white p-4 space-y-3">
                      <div className="flex items-center gap-3">
                        <input
                          value={cityRule.city}
                          onChange={(e) => updateLocationCityRule(section.key, cityIndex, {city: e.target.value})}
                          placeholder="Cidade"
                          className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand-primary/20"
                        />
                        <div className="w-40">
                          <CurrencyInput
                            value={cityRule.amount || 0}
                            onValueChange={(value) => updateLocationCityRule(section.key, cityIndex, {amount: value})}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand-primary/20"
                          />
                        </div>
                        <button type="button" onClick={() => removeLocationCityRule(section.key, cityIndex)} className="p-2 text-slate-400 hover:text-red-500">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="space-y-2">
                        {(cityRule.districts || []).map((districtRule, districtIndex) => (
                          <div key={districtRule.id || districtIndex} className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-3">
                            <input
                              value={districtRule.district}
                              onChange={(e) => updateLocationDistrictRule(section.key, cityIndex, districtIndex, {district: e.target.value})}
                              placeholder="Bairro"
                              className="flex-1 bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-brand-primary/20"
                            />
                            <div className="w-36">
                              <CurrencyInput
                                value={districtRule.amount || 0}
                                onValueChange={(value) => updateLocationDistrictRule(section.key, cityIndex, districtIndex, {amount: value})}
                                className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-brand-primary/20"
                              />
                            </div>
                            <button type="button" onClick={() => removeLocationDistrictRule(section.key, cityIndex, districtIndex)} className="p-1.5 text-slate-400 hover:text-red-500">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}

                        <button type="button" onClick={() => addLocationDistrictRule(section.key, cityIndex)} className="inline-flex items-center gap-2 text-sm font-semibold text-brand-primary">
                          <Plus className="w-4 h-4" /> Adicionar bairro
                        </button>
                      </div>
                    </div>
                  ))}

                  <button type="button" onClick={() => addLocationCityRule(section.key)} className="inline-flex items-center gap-2 rounded-2xl bg-brand-primary px-4 py-2.5 text-sm font-bold text-[#3F3A34]">
                    <Plus className="w-4 h-4" /> Adicionar cidade
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-[24px] border border-slate-100 bg-slate-50/70 p-4 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-base text-slate-800">Complexidade do orçamento</h3>
                <p className="mt-1 text-xs text-slate-500">Percentuais usados no módulo de orçamento para recalcular o valor final.</p>
              </div>
              <button type="button" onClick={addComplexityOption} className="inline-flex items-center gap-2 rounded-2xl bg-brand-primary px-4 py-2.5 text-sm font-bold text-[#3F3A34]">
                <Plus className="w-4 h-4" /> Adicionar opção
              </button>
            </div>

            <div className="space-y-3">
              {(settings.quoteComplexityOptions || []).map((option, index) => (
                <div key={option.key || index} className="grid gap-3 rounded-2xl border border-slate-100 bg-white p-4 md:grid-cols-[minmax(0,1.3fr)_140px_120px_44px]">
                  <input
                    value={option.label}
                    onChange={(e) => updateComplexityOption(index, {label: e.target.value, key: e.target.value.trim().toLowerCase().replace(/\s+/g, '-') || option.key})}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand-primary/20"
                    placeholder="Nome"
                  />
                  <PercentageInput
                    value={option.percent || 0}
                    onValueChange={(value) => updateComplexityOption(index, {percent: value})}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand-primary/20"
                  />
                  <select
                    value={option.active === false ? 'inactive' : 'active'}
                    onChange={(e) => updateComplexityOption(index, {active: e.target.value === 'active'})}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand-primary/20"
                  >
                    <option value="active">Ativo</option>
                    <option value="inactive">Inativo</option>
                  </select>
                  <button type="button" onClick={() => removeComplexityOption(index)} className="p-2 text-slate-400 hover:text-red-500">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Mao de obra Pia Esculpida */}
        <section className="bg-white p-6 rounded-[24px] border border-slate-100 shadow-sm space-y-6">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-50">
            <div className="w-10 h-10 bg-brand-primary/10 rounded-xl flex items-center justify-center text-brand-primary">
              <Scissors className="w-5 h-5" />
            </div>
            <h2 className="font-display font-bold text-lg text-slate-800">Mao de Obra Pia Esculpida</h2>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-slate-500 font-medium text-xs">Pia Simples (R$)</label>
                <CurrencyInput
                  value={settings.sculptedSinkRates?.simple || 0}
                  onValueChange={(value) => setSettings({ ...settings, sculptedSinkRates: { ...settings.sculptedSinkRates, simple: value } })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-slate-500 font-medium text-xs">Com Rampa (R$)</label>
                <CurrencyInput
                  value={settings.sculptedSinkRates?.ramp || 0}
                  onValueChange={(value) => setSettings({ ...settings, sculptedSinkRates: { ...settings.sculptedSinkRates, ramp: value } })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-medium"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-slate-500 font-medium text-xs">Valvula Oculta (R$)</label>
                <CurrencyInput
                  value={settings.sculptedSinkRates?.hiddenValve || 0}
                  onValueChange={(value) => setSettings({ ...settings, sculptedSinkRates: { ...settings.sculptedSinkRates, hiddenValve: value } })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-medium"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-slate-500 font-medium text-xs">Cuba Extra (R$)</label>
                <CurrencyInput
                  value={settings.sculptedSinkRates?.extraSink || 0}
                  onValueChange={(value) => setSettings({ ...settings, sculptedSinkRates: { ...settings.sculptedSinkRates, extraSink: value } })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-medium"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-slate-500 font-medium text-xs">Risco/Perda (%)</label>
              <PercentageInput
                value={settings.sculptedSinkRates?.riskPercentage || 0}
                onValueChange={(value) => setSettings({ ...settings, sculptedSinkRates: { ...settings.sculptedSinkRates, riskPercentage: value } })}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-medium"
              />
            </div>
          </div>
        </section>
        </>
        )}

        {/* Formas de Pagamento */}
        {showModule('payment') && (
        <section className="bg-white p-6 rounded-[24px] border border-slate-100 shadow-sm space-y-6 xl:col-span-2">
          <div className="flex items-center justify-between pb-4 border-b border-slate-50">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-brand-primary/10 rounded-xl flex items-center justify-center text-brand-primary">
                <CreditCard className="w-5 h-5" />
              </div>
              <h2 className="font-display font-bold text-lg text-slate-800">Formas de Pagamento</h2>
            </div>
            <button
              onClick={addPaymentMethod}
              className="flex items-center gap-2 text-brand-primary font-bold hover:underline"
            >
              <Plus className="w-5 h-5" />
              Adicionar
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {settings.paymentMethods.map((method, idx) => (
              <div key={idx} className="flex gap-4 items-end bg-slate-50 p-4 rounded-2xl border border-slate-100">
                <div className="flex-1 space-y-1.5">
                  <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Descricao</label>
                  <input
                    type="text"
                    value={method.name}
                    onChange={(e) => {
                      setSettings({
                        ...settings,
                        paymentMethods: settings.paymentMethods.map((currentMethod, methodIndex) => (
                          methodIndex === idx
                            ? {...currentMethod, name: e.target.value}
                            : currentMethod
                        )),
                      });
                    }}
                    className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all"
                  />
                </div>
                <div className="w-32 space-y-1.5">
                  <label className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Ajuste (%)</label>
                  <PercentageInput
                    value={method.adjustment}
                    onValueChange={(value) => {
                      setSettings({
                        ...settings,
                        paymentMethods: settings.paymentMethods.map((currentMethod, methodIndex) => (
                          methodIndex === idx
                            ? {...currentMethod, adjustment: value}
                            : currentMethod
                        )),
                      });
                    }}
                    className="w-full bg-white border border-slate-200 rounded-xl px-4 py-2 outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all font-mono"
                  />
                </div>
                <button
                  type="button"
                  aria-label="Remover forma de pagamento"
                  title="Remover forma de pagamento"
                  onClick={() => removePaymentMethod(idx)}
                  className="p-3 text-red-500 hover:bg-red-50 rounded-xl transition-all"
                >
                  <Trash2 className="w-5 h-5" />
                </button>
              </div>
            ))}
          </div>
        </section>
        )}

        {showModule('catalog') && (
        <section className="bg-white p-6 rounded-[24px] border border-slate-100 shadow-sm space-y-6 xl:col-span-3">
          <div className="flex items-center justify-between pb-4 border-b border-slate-50">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-brand-primary/10 rounded-xl flex items-center justify-center text-brand-primary">
                <Building className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display font-bold text-lg text-slate-800">Catálogo de chapas</h2>
                <p className="text-sm text-slate-400">Essas opções aparecem na compra e na adicao de chapas no estoque.</p>
              </div>
            </div>
          </div>

          {materialCatalogFeedback && (
            <div className={cn(
              "rounded-2xl px-4 py-3 text-sm font-semibold",
              materialCatalogFeedback.includes('sucesso')
                ? "bg-green-50 text-green-700"
                : "bg-red-50 text-red-700",
            )}>
              {materialCatalogFeedback}
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {[
              ['materialCategories', 'Categoria', 'Ex: Granito'],
              ['materialLines', 'Linha do material', 'Ex: Premium'],
              ['materialTypes', 'Tipo do material', 'Ex: Chapa'],
              ['naturalThicknesses', 'Espessuras naturais', 'Ex: 2cm'],
              ['slabThicknesses', 'Espessuras de lâminas', 'Ex: 12mm'],
              ['textures', 'Texturas', 'Ex: Escovado'],
            ].map(([field, label, placeholder]) => (
              <MaterialCatalogField
                key={field}
                label={label}
                placeholder={placeholder}
                values={settings.materialCatalog[field as MaterialCatalogListField] as string[]}
                onAdd={(value) => addMaterialCatalogValue(field as MaterialCatalogListField, value)}
                onRemove={(value) => removeMaterialCatalogValue(field as MaterialCatalogListField, value)}
                saving={materialCatalogSaving}
              />
            ))}
          </div>
        </section>
        )}

        {showModule('suppliers') && (
        <section className="bg-white p-6 rounded-[24px] border border-slate-100 shadow-sm space-y-6 xl:col-span-3">
          <div className="flex items-center justify-between pb-4 border-b border-slate-50">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-brand-primary/10 rounded-xl flex items-center justify-center text-brand-primary">
                <Building className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display font-bold text-lg text-slate-800">Fornecedores</h2>
                <p className="text-sm text-slate-400">Cadastros preparados para relacionamento com o catálogo de chapas.</p>
              </div>
            </div>
          </div>

          <SupplierCatalogField
            suppliers={settings.materialCatalog.suppliers}
            onAdd={addSupplier}
            onRemove={removeSupplier}
            saving={supplierSaving}
            feedback={supplierFeedback}
          />
        </section>
        )}

        {showModule('condominiums') && (
        <section className="bg-white p-6 rounded-[24px] border border-slate-100 shadow-sm space-y-6 xl:col-span-3">
          <div className="flex items-center justify-between pb-4 border-b border-slate-50">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-brand-primary/10 rounded-xl flex items-center justify-center text-brand-primary">
                <Building className="w-5 h-5" />
              </div>
              <h2 className="font-display font-bold text-lg text-slate-800">Condomínios e regras</h2>
            </div>
          </div>

          <form onSubmit={saveCondominium} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {!editingCondominium && condoDraftRecovered && (
              <div className="md:col-span-2">
                <DraftNotice
                  message="As últimas regras preenchidas para condomínio foram recuperadas para você continuar daqui."
                  savedAt={condoDraftSavedAt}
                  onClear={resetCondoForm}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-slate-500 font-medium text-sm">Nome do condomínio</label>
              <input value={condoName} onChange={(e) => setCondoName(e.target.value)} required className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20" />
            </div>
            <div className="space-y-1.5">
              <label className="text-slate-500 font-medium text-sm">Cidade</label>
              <input value={condoCity} onChange={(e) => setCondoCity(e.target.value)} required placeholder="Ex: Aruja" className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20" />
            </div>
            <div className="md:col-span-2 space-y-1.5">
              <label className="text-slate-500 font-medium text-sm">Tipo de endereço do condomínio</label>
              <select
                value={condoAddressMode || 'street'}
                onChange={(e) => setCondoAddressMode(e.target.value as CondominiumRule['addressMode'])}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20"
              >
                <option value="street">Rua e número</option>
                <option value="lot">Quadra e lote</option>
              </select>
              <p className="text-xs text-slate-400">Essa escolha define quais campos aparecem ao vincular o condomínio no cadastro do cliente.</p>
            </div>
            <div className="space-y-1.5">
              <label className="text-slate-500 font-medium text-sm">Início do trabalho</label>
              <input type="time" value={workStartHour} onChange={(e) => setWorkStartHour(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20" />
            </div>
            <div className="space-y-1.5">
              <label className="text-slate-500 font-medium text-sm">Fim do trabalho</label>
              <input type="time" value={workEndHour} onChange={(e) => setWorkEndHour(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20" />
            </div>
            <div className="md:col-span-2 space-y-2">
              <label className="text-slate-500 font-medium text-sm">Dias permitidos</label>
              <div className="flex flex-wrap gap-2">
                {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab', 'Dom'].map((label, index) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => toggleWeekday(index)}
                    className={cn('px-3 py-2 rounded-xl text-xs font-bold', allowedWeekdays.includes(index) ?'bg-brand-primary text-[#3F3A34]' : 'bg-slate-100 text-slate-500')}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-600">
              <input type="checkbox" checked={blockNationalHolidays} onChange={(e) => setBlockNationalHolidays(e.target.checked)} className="h-4 w-4 accent-brand-primary" />
              Bloquear feriados nacionais
            </label>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-600">
              <input type="checkbox" checked={blockCityHolidays} onChange={(e) => setBlockCityHolidays(e.target.checked)} className="h-4 w-4 accent-brand-primary" />
              Bloquear feriados da cidade
            </label>
            <div className="md:col-span-2 space-y-1.5">
              <label className="text-slate-500 font-medium text-sm">Observações</label>
              <textarea value={condoNotes} onChange={(e) => setCondoNotes(e.target.value)} className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20 min-h-[80px]" />
            </div>
            <div className="md:col-span-2 flex items-center gap-3">
              <button type="submit" className="bg-brand-primary text-[#3F3A34] px-5 py-2.5 rounded-xl text-sm font-bold">
                {editingCondominium ?'Atualizar condomínio' : 'Cadastrar condomínio'}
              </button>
              {editingCondominium && (
                <button type="button" onClick={resetCondoForm} className="px-5 py-2.5 rounded-xl bg-slate-100 text-slate-600 text-sm font-bold">
                  Cancelar edição
                </button>
              )}
            </div>
            {!editingCondominium && (
              <div className="md:col-span-2">
                <DraftAutosaveStatus savedAt={condoDraftSavedAt} />
              </div>
            )}
          </form>

          <div className="space-y-2 pt-4 border-t border-slate-50">
            {condominiums.map((condo) => (
              <div key={condo.id} className="rounded-2xl bg-slate-50 p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div>
                  <div className="font-bold text-slate-900">{condo.name}</div>
                  <div className="text-xs text-slate-500">
                    {condo.city} · {(condo.addressMode || 'street') === 'lot' ? 'Quadra e lote' : 'Rua e número'} · {condo.workStartHour}-{condo.workEndHour} · Dias: {condo.allowedWeekdays.map((item) => ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab', 'Dom'][item]).join(', ')}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCondominium(condo);
                      setCondoName(condo.name);
                      setCondoCity(condo.city);
                      setCondoAddressMode(condo.addressMode || 'street');
                      setWorkStartHour(condo.workStartHour);
                      setWorkEndHour(condo.workEndHour);
                      setAllowedWeekdays(condo.allowedWeekdays || [0, 1, 2, 3, 4]);
                      setBlockNationalHolidays(Boolean(condo.blockNationalHolidays));
                      setBlockCityHolidays(Boolean(condo.blockCityHolidays));
                      setCondoNotes(condo.notes || '');
                    }}
                    className="px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs font-bold text-slate-600"
                  >
                    Editar
                  </button>
                  <button type="button" onClick={() => removeCondominium(condo.id)} className="px-3 py-2 rounded-lg bg-red-50 text-red-600 text-xs font-bold">
                    Excluir
                  </button>
                </div>
              </div>
            ))}
            {condominiums.length === 0 && (
              <div className="rounded-2xl bg-slate-50 p-4 text-sm font-semibold text-slate-400">Nenhum condomínio cadastrado.</div>
            )}
          </div>
        </section>
        )}
      </div>
    </div>
  );
};

const MaterialCatalogField: React.FC<{
  label: string;
  placeholder: string;
  values: string[];
  onAdd: (value: string) => Promise<boolean> | boolean;
  onRemove: (value: string) => Promise<boolean> | boolean;
  saving: boolean;
}> = ({label, placeholder, values, onAdd, onRemove, saving}) => {
  const [draft, setDraft] = useState('');

  return (
    <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4 space-y-3">
      <div>
        <div className="font-bold text-slate-800">{label}</div>
        <div className="text-xs text-slate-400">Adicione, remova e reorganize conforme o uso da marmoraria.</div>
      </div>

      <div className="flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={placeholder}
          className="flex-1 bg-white border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20"
        />
        <button
          type="button"
          disabled={saving}
          onClick={async () => {
            const saved = await onAdd(draft);
            if (saved) setDraft('');
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-brand-primary px-4 py-2.5 text-sm font-bold text-[#3F3A34] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Plus className="w-4 h-4" />
          Adicionar
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {values.map((value) => (
          <button
            key={value}
            type="button"
            disabled={saving}
            onClick={async () => { await onRemove(value); }}
            className="inline-flex items-center gap-2 rounded-full bg-white border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {value}
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        ))}
        {values.length === 0 && (
          <div className="text-sm font-semibold text-slate-400">Nenhuma opção cadastrada.</div>
        )}
      </div>
    </div>
  );
};

const SupplierCatalogField: React.FC<{
  suppliers: SupplierContact[];
  onAdd: (supplier: SupplierContact) => Promise<boolean>;
  onRemove: (supplierId: string) => Promise<void>;
  saving: boolean;
  feedback: string;
}> = ({suppliers, onAdd, onRemove, saving, feedback}) => {
  const [draft, setDraft] = useState<SupplierContact>({
    id: '',
    name: '',
    whatsapp: '',
    contactName: '',
    city: '',
    notes: '',
  });
  const [editingSupplierId, setEditingSupplierId] = useState('');

  const handleAdd = async () => {
    const saved = await onAdd(draft);
    if (!saved) return;
    setDraft({id: '', name: '', whatsapp: '', contactName: '', city: '', notes: ''});
    setEditingSupplierId('');
  };

  const startEditing = (supplier: SupplierContact) => {
    setDraft({
      id: supplier.id || '',
      name: supplier.name || '',
      whatsapp: supplier.whatsapp || '',
      contactName: supplier.contactName || '',
      city: supplier.city || '',
      notes: supplier.notes || '',
    });
    setEditingSupplierId(supplier.id || supplier.name);
  };

  const cancelEditing = () => {
    setDraft({id: '', name: '', whatsapp: '', contactName: '', city: '', notes: ''});
    setEditingSupplierId('');
  };

  return (
    <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4 space-y-4 xl:col-span-2">
      <div>
        <div className="font-bold text-slate-800">Fornecedores</div>
        <div className="text-xs text-slate-400">Cadastre o nome e o WhatsApp para enviar o pedido direto do estoque.</div>
        {feedback && (
          <div className={cn(
            "mt-2 text-xs font-semibold",
            feedback.includes('sucesso') ? "text-green-600" : "text-red-600",
          )}>
            {feedback}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        <input
          value={draft.name}
          onChange={(e) => setDraft({...draft, name: e.target.value})}
          placeholder="Nome do fornecedor"
          className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20"
        />
        <input
          value={draft.whatsapp}
          onChange={(e) => setDraft({...draft, whatsapp: e.target.value})}
          placeholder="WhatsApp com DDD"
          className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20"
        />
        <input
          value={draft.contactName}
          onChange={(e) => setDraft({...draft, contactName: e.target.value})}
          placeholder="Nome do contato"
          className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20"
        />
        <input
          value={draft.city}
          onChange={(e) => setDraft({...draft, city: e.target.value})}
          placeholder="Cidade"
          className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20"
        />
      </div>

      <textarea
        value={draft.notes}
        onChange={(e) => setDraft({...draft, notes: e.target.value})}
        placeholder="Observações do fornecedor"
        className="w-full min-h-[72px] bg-white border border-slate-200 rounded-xl px-4 py-2.5 outline-none focus:ring-2 focus:ring-brand-primary/20"
      />

      <button
        type="button"
        onClick={handleAdd}
        disabled={saving}
        className="inline-flex items-center gap-2 rounded-xl bg-brand-primary px-4 py-2.5 text-sm font-bold text-[#3F3A34] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {saving ? (
          <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
        ) : (
          <Plus className="w-4 h-4" />
        )}
        {saving ? 'Salvando fornecedor...' : editingSupplierId ? 'Salvar fornecedor' : 'Adicionar fornecedor'}
      </button>
      {editingSupplierId && (
        <button
          type="button"
          onClick={cancelEditing}
          disabled={saving}
          className="ml-2 inline-flex items-center gap-2 rounded-xl bg-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 transition-all hover:bg-slate-300 disabled:cursor-not-allowed disabled:opacity-60"
        >
          Cancelar edição
        </button>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {suppliers.map((supplier) => (
          <div key={supplier.id || `${supplier.name}-${supplier.whatsapp || ''}-${supplier.city || ''}`} className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-bold text-slate-800">{supplier.name}</div>
                {supplier.whatsapp && <div className="text-xs text-slate-500 mt-1">WhatsApp: {supplier.whatsapp}</div>}
                {supplier.contactName && <div className="text-xs text-slate-500">Contato: {supplier.contactName}</div>}
                {supplier.city && <div className="text-xs text-slate-500">Cidade: {supplier.city}</div>}
                {supplier.notes && <div className="text-xs text-slate-400 mt-2">{supplier.notes}</div>}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => startEditing(supplier)}
                  disabled={saving}
                  className="rounded-xl bg-brand-primary/10 p-2 text-brand-primary transition-all hover:bg-brand-primary/20 disabled:cursor-not-allowed disabled:opacity-60"
                  title="Editar fornecedor"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onRemove(supplier.id || '')}
                  disabled={saving}
                  className="rounded-xl bg-red-50 p-2 text-red-600 transition-all hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                  title="Excluir fornecedor"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ))}
        {suppliers.length === 0 && (
          <div className="text-sm font-semibold text-slate-400">Nenhum fornecedor cadastrado.</div>
        )}
      </div>
    </div>
  );
};



