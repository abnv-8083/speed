const Product = require('../../../models/Product');

/**
 * Default Speedatnet Service Catalogue (Section 5).
 * Prices are initialized to 0 (admin-configurable; never invented)
 * and document checklists to [] (admin-configurable; never invented).
 */
const DEFAULT_SPEEDATNET_SERVICES = [
  // University Services (8)
  { name: 'Admission Registration', malayalam_name: 'അഡ്മിഷൻ രജിസ്ട്രേഷൻ', category: 'University Services', menu_group: 'University Services', menu_order: 1 },
  { name: 'Exam Registration', malayalam_name: 'പരീക്ഷാ രജിസ്ട്രേഷൻ', category: 'University Services', menu_group: 'University Services', menu_order: 2 },
  { name: 'Revaluation Registration', malayalam_name: 'റീവാലുവേഷൻ രജിസ്ട്രേഷൻ', category: 'University Services', menu_group: 'University Services', menu_order: 3 },
  { name: 'Study Materials', malayalam_name: 'സ്റ്റഡി മെറ്റീരിയൽസ്', category: 'University Services', menu_group: 'University Services', menu_order: 4 },
  { name: 'Grade Card Updating', malayalam_name: 'ഗ്രേഡ് കാർഡ് അപ്‌ഡേറ്റിംഗ്', category: 'University Services', menu_group: 'University Services', menu_order: 5 },
  { name: 'Original Certificate', malayalam_name: 'ഒറിജിനൽ സർട്ടിഫിക്കറ്റ്', category: 'University Services', menu_group: 'University Services', menu_order: 6 },
  { name: 'Migration Certificate', malayalam_name: 'മൈഗ്രേഷൻ സർട്ടിഫിക്കറ്റ്', category: 'University Services', menu_group: 'University Services', menu_order: 7 },
  { name: 'Equivalency Certificate', malayalam_name: 'ഇക്വിവലൻസി സർട്ടിഫിക്കറ്റ്', category: 'University Services', menu_group: 'University Services', menu_order: 8 },

  // Government Services (13)
  { name: 'Income Certificate', malayalam_name: 'വരുമാന സർട്ടിഫിക്കറ്റ്', category: 'Government Services', menu_group: 'Government Services', menu_order: 1 },
  { name: 'Caste Certificate', malayalam_name: 'ജാതി സർട്ടിഫിക്കറ്റ്', category: 'Government Services', menu_group: 'Government Services', menu_order: 2 },
  { name: 'Community Certificate', malayalam_name: 'കമ്മ്യൂണിറ്റി സർട്ടിഫിക്കറ്റ്', category: 'Government Services', menu_group: 'Government Services', menu_order: 3 },
  { name: 'Minority Certificate', malayalam_name: 'ന്യൂനപക്ഷ സർട്ടിഫിക്കറ്റ്', category: 'Government Services', menu_group: 'Government Services', menu_order: 4 },
  { name: 'Non-Creamy Layer', malayalam_name: 'നോൺ-ക്രീമി ലെയർ സർട്ടിഫിക്കറ്റ്', category: 'Government Services', menu_group: 'Government Services', menu_order: 5 },
  { name: 'Land Certificate', malayalam_name: 'ഭൂമി സർട്ടിഫിക്കറ്റ്', category: 'Government Services', menu_group: 'Government Services', menu_order: 6 },
  { name: 'Possession Certificate', malayalam_name: 'കൈവശാവകാശ സർട്ടിഫിക്കറ്റ്', category: 'Government Services', menu_group: 'Government Services', menu_order: 7 },
  { name: 'Dependency Certificate', malayalam_name: 'ആശ്രിത സർട്ടിഫിക്കറ്റ്', category: 'Government Services', menu_group: 'Government Services', menu_order: 8 },
  { name: 'Family Membership Certificate', malayalam_name: 'കുടുംബാംഗത്വ സർട്ടിഫിക്കറ്റ്', category: 'Government Services', menu_group: 'Government Services', menu_order: 9 },
  { name: 'Legal Heir Certificate', malayalam_name: 'അവകാശ സർട്ടിഫിക്കറ്റ്', category: 'Government Services', menu_group: 'Government Services', menu_order: 10 },
  { name: 'Relationship Certificate', malayalam_name: 'ബന്ധുത്വ സർട്ടിഫിക്കറ്റ്', category: 'Government Services', menu_group: 'Government Services', menu_order: 11 },
  { name: 'Nativity Certificate', malayalam_name: 'നേറ്റിവിറ്റി സർട്ടിഫിക്കറ്റ്', category: 'Government Services', menu_group: 'Government Services', menu_order: 12 },
  { name: 'Domicile Certificate', malayalam_name: 'ഡോമിസൈൽ സർട്ടിഫിക്കറ്റ്', category: 'Government Services', menu_group: 'Government Services', menu_order: 13 },

  // Other Services (12)
  { name: 'PSC', malayalam_name: 'PSC സേവനങ്ങൾ', category: 'Other Services', menu_group: 'PSC & Passport', menu_order: 1 },
  { name: 'Passport', malayalam_name: 'പാസ്‌പോർട്ട് സേവനങ്ങൾ', category: 'Other Services', menu_group: 'PSC & Passport', menu_order: 2 },
  { name: 'GST', malayalam_name: 'GST സേവനങ്ങൾ', category: 'Other Services', menu_group: 'Other Services', menu_order: 3 },
  { name: 'Provident Fund', malayalam_name: 'പ്രൊവിഡന്റ് ഫണ്ട് (PF)', category: 'Other Services', menu_group: 'Other Services', menu_order: 4 },
  { name: 'Email', malayalam_name: 'ഇ-മെയിൽ സേവനങ്ങൾ', category: 'Other Services', menu_group: 'Printing & Documentation', menu_order: 5 },
  { name: 'E-payment', malayalam_name: 'ഇ-പേയ്‌മെന്റ്', category: 'Other Services', menu_group: 'Printing & Documentation', menu_order: 6 },
  { name: 'Printing', malayalam_name: 'പ്രിന്റിംഗ്', category: 'Other Services', menu_group: 'Printing & Documentation', menu_order: 7 },
  { name: 'Photocopy', malayalam_name: 'ഫോട്ടോകോപ്പി', category: 'Other Services', menu_group: 'Printing & Documentation', menu_order: 8 },
  { name: 'Lamination', malayalam_name: 'ലാമിനേഷൻ', category: 'Other Services', menu_group: 'Printing & Documentation', menu_order: 9 },
  { name: 'Spiral Binding', malayalam_name: 'സ്പൈറൽ ബൈൻഡിംഗ്', category: 'Other Services', menu_group: 'Printing & Documentation', menu_order: 10 },
  { name: 'Hard Binding', malayalam_name: 'ഹാർഡ് ബൈൻഡിംഗ്', category: 'Other Services', menu_group: 'Printing & Documentation', menu_order: 11 },
  { name: 'DTP & Project Works', malayalam_name: 'DTP & പ്രോജക്ട് വർക്കുകൾ', category: 'Other Services', menu_group: 'Printing & Documentation', menu_order: 12 },
];

/**
 * Idempotently insert any missing Speedatnet catalogue services into `Product`
 * without altering existing prices, names, or checklists configured by admins.
 */
async function ensureDefaultServiceCatalogue() {
  const existing = await Product.find({
    type: 'service',
    name: { $not: /^\[DELETED\]/i },
  })
    .select('name category menu_group')
    .lean();

  const existingByName = new Map(existing.map((p) => [p.name.trim().toLowerCase(), p]));
  const toInsert = [];

  for (const svc of DEFAULT_SPEEDATNET_SERVICES) {
    const key = svc.name.trim().toLowerCase();
    if (!existingByName.has(key)) {
      toInsert.push({
        name:               svc.name,
        malayalam_name:     svc.malayalam_name,
        type:               'service',
        category:           svc.category,
        menu_group:         svc.menu_group,
        price:              0,
        cost_price:         0,
        stock:              0,
        is_active:          true,
        is_blocked:         false,
        whatsapp_enabled:   true,
        menu_order:         svc.menu_order,
        document_checklist: [],
      });
    }
  }

  if (toInsert.length > 0) {
    await Product.insertMany(toInsert);
  }

  return { inserted: toInsert.length, total_defaults: DEFAULT_SPEEDATNET_SERVICES.length };
}

module.exports = {
  DEFAULT_SPEEDATNET_SERVICES,
  ensureDefaultServiceCatalogue,
};
