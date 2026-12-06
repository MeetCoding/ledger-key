/* LedgerKey languages.
   Display language (Ctrl+K): interface text is translated where it appears; data you type (names, narrations) is never translated.
   Data-entry language (Ctrl+W): with Hindi, Latin letters typed in name and narration fields become Devanagari
   (phonetic, ITRANS-style: "raam" → राम, "namaste" → नमस्ते, "bhaarat" → भारत). Runs in the app and in Node tests. */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------- Hindi interface dictionary
  const HI = {
    // chrome, keys and common words
    'Quit': 'बाहर निकलें', 'Accept': 'स्वीकार करें', 'Accept (Ctrl+A)': 'स्वीकार करें (Ctrl+A)', 'Company': 'कंपनी', 'Features': 'विशेषताएं', 'Configure': 'विन्यास',
    'Create': 'बनाएं', 'Alter': 'बदलें', 'Delete': 'हटाएं', 'Delete (Alt+D)': 'हटाएं (Alt+D)', 'Select': 'चुनें', 'Shut': 'बंद करें', 'Help': 'सहायता',
    'Go To': 'पर जाएं', 'Import': 'आयात', 'Export': 'निर्यात', 'Export (Ctrl+E)': 'निर्यात (Ctrl+E)', 'Print': 'प्रिंट', 'Print (Ctrl+P)': 'प्रिंट (Ctrl+P)',
    'Share': 'साझा करें', 'Exchange': 'आदान-प्रदान', 'Data': 'डेटा', 'Masters': 'मास्टर्स', 'Vouchers': 'वाउचर', 'Reports': 'रिपोर्ट', 'Recent': 'हाल के',
    'Date': 'तिथि', 'Period': 'अवधि', 'From': 'से', 'To': 'तक', 'Name': 'नाम', 'Under': 'अधीन', 'Type': 'प्रकार', 'Status': 'स्थिति', 'Details': 'विवरण',
    'Particulars': 'विवरण', 'Debit': 'नामे', 'Credit': 'जमा', 'Balance': 'शेष', 'Total': 'कुल', 'Rate': 'दर', 'Quantity': 'मात्रा', 'Value': 'मूल्य',
    'Party': 'पार्टी', 'Item': 'आइटम', 'Items': 'आइटम', 'Unit': 'इकाई', 'Units': 'इकाइयां', 'Group': 'समूह', 'Ledger': 'खाता', 'Godown': 'गोदाम',
    'Batch': 'बैच', 'Category': 'श्रेणी', 'Description': 'विवरण', 'Notes': 'टिप्पणियां', 'Text': 'पाठ', 'Key': 'कुंजी', 'Where': 'जहां', 'Duplicate': 'प्रतिलिपि',
    'Duplicate (Alt+2)': 'प्रतिलिपि (Alt+2)', 'Simple': 'सरल', 'Compound': 'संयुक्त', 'Primary': 'प्राथमिक', 'Pending': 'लंबित', 'Cancelled': 'रद्द',
    'Error': 'त्रुटि', 'User': 'उपयोगकर्ता', 'Action': 'क्रिया', 'Monthly': 'मासिक', 'Quarterly': 'त्रैमासिक', 'Regular': 'नियमित', 'Goods': 'माल', 'Services': 'सेवाएं',
    'Taxable': 'कर योग्य', 'Not Applicable': 'लागू नहीं', 'Composition': 'कंपोज़िशन', 'Exports': 'निर्यात', 'Coming in later releases': 'आगामी संस्करणों में',
    'Drill down': 'विस्तार देखें', 'End of List': 'सूची का अंत', 'Change Period': 'अवधि बदलें', 'Current Period': 'चालू अवधि', 'Periodicity': 'आवधिकता',
    'Yes': 'हां', 'No': 'नहीं', 'Change Mode': 'मोड बदलें', 'Hide Line': 'पंक्ति छिपाएं', 'Unhide All': 'सभी दिखाएं', 'Unhide Last': 'अंतिम दिखाएं',
    'Remove Line': 'पंक्ति हटाएं', 'Copies': 'प्रतियां', 'Number of copies:': 'प्रतियों की संख्या:', 'Current screen': 'वर्तमान स्क्रीन',
    'Save PDF': 'PDF सहेजें', 'Save PDF (Ctrl+E)': 'PDF सहेजें (Ctrl+E)', 'Save current screen as PDF': 'वर्तमान स्क्रीन को PDF के रूप में सहेजें',
    'Current screen to CSV / Excel': 'वर्तमान स्क्रीन CSV / Excel में', 'Current screen to PDF': 'वर्तमान स्क्रीन PDF में', 'CSV (opens in Excel)': 'CSV (Excel में खुलता है)',
    // gateway and menus
    'Gateway of LedgerKey': 'लेजरकी का प्रवेश द्वार', 'Dashboard': 'डैशबोर्ड', 'Create Master': 'मास्टर बनाएं', 'Chart of Accounts': 'खातों का चार्ट',
    'Groups and Ledgers': 'समूह और खाते', 'Statements of Accounts': 'खातों के विवरण', 'Statements of Inventory': 'स्टॉक के विवरण', 'Account Books': 'खाता बहियां',
    'Inventory Books': 'स्टॉक बहियां', 'Display More Reports': 'और रिपोर्ट देखें', 'Exception Reports': 'अपवाद रिपोर्ट', 'Banking': 'बैंकिंग',
    'Accounting': 'लेखांकन', 'Inventory': 'स्टॉक', 'Taxation': 'कराधान', 'Statutory Details': 'वैधानिक विवरण', 'Keyboard Shortcuts': 'कीबोर्ड शॉर्टकट',
    'About LedgerKey': 'लेजरकी के बारे में', 'Data Path': 'डेटा पथ', 'Backup': 'बैकअप', 'Restore': 'पुनर्स्थापित करें', 'Repair': 'मरम्मत',
    'Restore Backup': 'बैकअप पुनर्स्थापित करें', 'Backup to folder': 'फ़ोल्डर में बैकअप', 'LedgerKey backup': 'लेजरकी बैकअप',
    'LedgerKey backup (as new company)': 'लेजरकी बैकअप (नई कंपनी के रूप में)', 'Import Tally XML': 'Tally XML आयात करें',
    'Tally XML (masters and vouchers)': 'Tally XML (मास्टर्स और वाउचर)', 'Tally XML export': 'Tally XML निर्यात', 'Masters to CSV (ledgers)': 'मास्टर्स CSV में (खाते)',
    'Synchronisation': 'सिंक्रनाइज़ेशन', 'Connected Banking': 'कनेक्टेड बैंकिंग', 'GST: Upload Returns': 'GST: रिटर्न अपलोड करें', 'E-mail': 'ई-मेल', 'WhatsApp': 'व्हाट्सऐप',
    // company
    'Create Company': 'कंपनी बनाएं', 'Alter Company': 'कंपनी बदलें', 'Select Company': 'कंपनी चुनें', 'List of Companies': 'कंपनियों की सूची',
    'Company Features': 'कंपनी की विशेषताएं', 'Mailing Details': 'डाक विवरण', 'Mailing name': 'डाक नाम', 'Address': 'पता', 'State': 'राज्य', 'Country': 'देश',
    'Pincode': 'पिन कोड', 'Telephone': 'टेलीफ़ोन', 'Mobile': 'मोबाइल', 'Website': 'वेबसाइट', 'Books and Financial Year Details': 'बहियां और वित्तीय वर्ष विवरण',
    'Financial year beginning from': 'वित्तीय वर्ष आरंभ', 'Books beginning from': 'बहियां आरंभ', 'Base Currency Information': 'आधार मुद्रा जानकारी',
    'Base currency symbol': 'आधार मुद्रा चिह्न', 'Currency': 'मुद्रा', 'Behaviour': 'व्यवहार',
    'Maintain inventory': 'स्टॉक रखें', 'Integrate accounts with inventory': 'खातों को स्टॉक से जोड़ें', 'Maintain multiple godowns': 'अनेक गोदाम रखें',
    'Maintain batch-wise details': 'बैच-वार विवरण रखें', 'Maintain bill-wise details': 'बिल-वार विवरण रखें', 'Use bill of materials (BoM)': 'सामग्री सूची (BoM) का उपयोग करें',
    'Use discount column in invoices': 'चालान में छूट कॉलम', 'Use price levels': 'मूल्य स्तर का उपयोग करें', 'Use tracking numbers (Delivery/Receipt Notes)': 'ट्रैकिंग नंबर (डिलीवरी/प्राप्ति नोट)',
    'Warn when stock goes negative': 'स्टॉक ऋणात्मक होने पर चेतावनी', 'Warn when cash balance goes negative': 'नकद शेष ऋणात्मक होने पर चेतावनी',
    'Show current balances during voucher entry': 'वाउचर प्रविष्टि में वर्तमान शेष दिखाएं', 'Enable Goods and Services Tax (GST)': 'माल और सेवा कर (GST) चालू करें',
    'Enable order processing (Sales/Purchase Orders)': 'ऑर्डर प्रोसेसिंग चालू करें (बिक्री/खरीद ऑर्डर)', 'Enable cost centres': 'लागत केंद्र चालू करें',
    'Maintain payroll': 'पेरोल रखें', 'Print voucher after saving': 'सहेजने के बाद वाउचर प्रिंट करें', 'Show consignee (ship to) in invoices': 'चालान में प्रेषिती (शिप टू) दिखाएं',
    'Use double entry (Dr/Cr) for all voucher types': 'सभी वाउचर में दोहरी प्रविष्टि (नामे/जमा)',
    // masters
    'Create Ledger': 'खाता बनाएं', 'Alter Ledger': 'खाता बदलें', 'Create Group': 'समूह बनाएं', 'Create Item': 'आइटम बनाएं', 'Alter Item': 'आइटम बदलें',
    'List of Ledger Accounts': 'खातों की सूची', 'List of Groups': 'समूहों की सूची', 'List of Stock Items': 'स्टॉक आइटम की सूची', 'List of Stock Groups': 'स्टॉक समूहों की सूची',
    'List of Stock Categories': 'स्टॉक श्रेणियों की सूची', 'List of Categories': 'श्रेणियों की सूची', 'List of Godowns': 'गोदामों की सूची', 'List of Units': 'इकाइयों की सूची',
    'List of Voucher Types': 'वाउचर प्रकारों की सूची', 'List of States': 'राज्यों की सूची', 'List of Active Batches': 'सक्रिय बैचों की सूची',
    'Nature of Group': 'समूह की प्रकृति', 'Nature of group': 'समूह की प्रकृति', 'Does it affect gross profit': 'क्या यह सकल लाभ को प्रभावित करता है',
    'Opening Balance': 'प्रारंभिक शेष', 'Closing Balance': 'अंतिम शेष', 'Closing Balance Debit': 'अंतिम शेष नामे', 'Diff. in Opening Balances': 'प्रारंभिक शेष में अंतर',
    'Bank Account Details': 'बैंक खाता विवरण', 'A/c No.': 'खाता सं.', 'Bank name': 'बैंक का नाम', 'IFS Code': 'IFS कोड', 'PAN/IT No.': 'PAN/आयकर सं.',
    'Tax Registration Details': 'कर पंजीकरण विवरण', 'Registration type': 'पंजीकरण प्रकार', 'Registration Types': 'पंजीकरण प्रकार',
    'Stock Item': 'स्टॉक आइटम', 'Stock Items': 'स्टॉक आइटम', 'Stock Group': 'स्टॉक समूह', 'Stock Category': 'स्टॉक श्रेणी', 'Name of Item': 'आइटम का नाम',
    'Symbol': 'चिह्न', 'Formal name': 'औपचारिक नाम', 'Number of decimal places': 'दशमलव स्थान', 'First unit': 'पहली इकाई', 'Second unit': 'दूसरी इकाई',
    'Conversion': 'रूपांतरण', 'Alternate units': 'वैकल्पिक इकाइयां', 'Types of Units': 'इकाइयों के प्रकार', 'Costing method': 'लागत पद्धति', 'Costing Methods': 'लागत पद्धतियां',
    'Costing': 'लागत', 'Part number': 'पार्ट नंबर', 'Reorder level (quantity)': 'पुनः ऑर्डर स्तर (मात्रा)', 'Reorder Level': 'पुनः ऑर्डर स्तर',
    'Standard cost (rate)': 'मानक लागत (दर)', 'Standard selling price': 'मानक बिक्री मूल्य', 'Maintain in batches': 'बैच में रखें',
    'Track date of manufacture': 'निर्माण तिथि रखें', 'Use expiry dates': 'समाप्ति तिथि का उपयोग करें', 'Expiry Date': 'समाप्ति तिथि', 'Expiry date': 'समाप्ति तिथि',
    'Expiry': 'समाप्ति', 'Mfg. Date': 'निर्माण तिथि', 'Opening Qty': 'प्रारंभिक मात्रा', 'Opening Balance: Quantity': 'प्रारंभिक शेष: मात्रा',
    'Bill of Materials': 'सामग्री सूची', 'Use BoM': 'BoM का उपयोग', 'Set components (BoM) after saving': 'सहेजने के बाद घटक (BoM) सेट करें',
    'Should quantities of items be added': 'क्या आइटम की मात्राएं जोड़ी जाएं', 'Third-party stock': 'तृतीय-पक्ष स्टॉक',
    'Price List': 'मूल्य सूची', 'Price Levels': 'मूल्य स्तर', 'Price Level': 'मूल्य स्तर', 'Price level': 'मूल्य स्तर', 'Valid from': 'से मान्य', 'Valid to': 'तक मान्य',
    'From quantity': 'मात्रा से', 'Disc %': 'छूट %', 'Voucher Type': 'वाउचर प्रकार', 'Voucher Types': 'वाउचर प्रकार', 'Types of Voucher': 'वाउचर के प्रकार',
    'Type of Voucher': 'वाउचर का प्रकार', 'Select type of voucher': 'वाउचर का प्रकार चुनें', 'Abbreviation': 'संक्षिप्त नाम', 'Abbr.': 'संक्षेप',
    'Method of voucher numbering': 'वाउचर क्रमांकन की विधि',
    // vouchers
    'Alter Voucher': 'वाउचर बदलें', 'Vch No.': 'वाउचर सं.', 'Vch Type': 'वाउचर प्रकार', 'Insert Vch': 'वाउचर डालें', 'Duplicate Vch': 'वाउचर प्रतिलिपि',
    'Delete Vch': 'वाउचर हटाएं', 'Cancel Vch': 'वाउचर रद्द करें', 'Cancel Vch (Alt+X)': 'वाउचर रद्द करें (Alt+X)', 'Add Vch': 'वाउचर जोड़ें',
    'Next Vch': 'अगला वाउचर', 'Previous Vch': 'पिछला वाउचर', 'Change Voucher Type': 'वाउचर प्रकार बदलें', 'As Voucher': 'वाउचर के रूप में',
    'Accounting Invoice': 'लेखा चालान', 'Item Invoice': 'आइटम चालान', 'Optional Vouchers': 'वैकल्पिक वाउचर', 'Other Vouchers': 'अन्य वाउचर',
    'Order No.': 'ऑर्डर सं.', 'Ordered': 'ऑर्डर किया', 'Close Order': 'ऑर्डर बंद करें', 'Pending Orders': 'लंबित ऑर्डर', 'Due on': 'देय तिथि',
    'Consignee (Ship to)': 'प्रेषिती (शिप टू)', 'Same as Buyer': 'क्रेता के समान', 'Place of Supply': 'आपूर्ति का स्थान', 'Overdue by': 'अतिदेय',
    // reports
    'Balance Sheet': 'तुलन पत्र', 'Profit & Loss A/c': 'लाभ और हानि खाता', 'Trial Balance': 'तलपट', 'Day Book': 'दैनिक बही', 'Cash Flow': 'नकद प्रवाह',
    'Ledger Vouchers': 'खाता वाउचर', 'Group Summary': 'समूह सारांश', 'Cash/Bank Book(s)': 'नकद/बैंक बही', 'Ratio Analysis': 'अनुपात विश्लेषण',
    'Edit Log': 'संपादन लॉग', 'Negative Ledgers': 'ऋणात्मक खाते', 'Negative Stock': 'ऋणात्मक स्टॉक', 'Bill-wise Outstandings': 'बिल-वार बकाया',
    'Gross Profit b/f': 'सकल लाभ आगे लाया', 'Gross Profit c/o': 'सकल लाभ आगे ले गए', 'Gross Loss b/f': 'सकल हानि आगे लाई', 'Gross Loss c/o': 'सकल हानि आगे ले गए',
    'Nett Profit': 'शुद्ध लाभ', 'Nett Loss': 'शुद्ध हानि', 'Stock Summary': 'स्टॉक सारांश', 'Godown Summary': 'गोदाम सारांश', 'Batch Summary': 'बैच सारांश',
    'Movement Analysis': 'संचलन विश्लेषण', 'Ageing Analysis': 'आयु विश्लेषण', 'Reorder Status': 'पुनः ऑर्डर स्थिति', 'Stock Query': 'स्टॉक पूछताछ',
    'Stock Vouchers': 'स्टॉक वाउचर', 'Stock Item Monthly Summary': 'स्टॉक आइटम मासिक सारांश', 'Item Movement by Party': 'पार्टी-वार आइटम संचलन',
    'Closing Qty': 'अंतिम मात्रा', 'Closing Quantity': 'अंतिम मात्रा', 'Closing Value': 'अंतिम मूल्य', 'Inwards Qty': 'आवक मात्रा', 'Outwards Qty': 'जावक मात्रा',
    'Net Issued': 'शुद्ध जारी', 'Items in stock': 'स्टॉक में आइटम', 'Shortfall': 'कमी', 'Pending Value': 'लंबित मूल्य', 'Voucher Count': 'वाउचर संख्या',
    'Sales Order Book': 'बिक्री ऑर्डर बही', 'Purchase Order Book': 'खरीद ऑर्डर बही', 'Sales Orders Outstanding': 'बकाया बिक्री ऑर्डर',
    'Purchase Orders Outstanding': 'बकाया खरीद ऑर्डर', 'Date & Time': 'तिथि और समय', 'Master / Voucher': 'मास्टर / वाउचर', 'Particulars / Problem': 'विवरण / समस्या',
    'Show running balance:': 'चालू शेष दिखाएं:', 'Show opening balance and transactions:': 'प्रारंभिक शेष और लेनदेन दिखाएं:', 'Show opening, inwards and outwards:': 'प्रारंभिक, आवक और जावक दिखाएं:',
    // GST
    'GST': 'GST', 'GST Details': 'GST विवरण', 'GST Details (company)': 'GST विवरण (कंपनी)', 'GST Reports': 'GST रिपोर्ट', 'GST Classification': 'GST वर्गीकरण',
    'GST Classifications': 'GST वर्गीकरण', 'GST classification': 'GST वर्गीकरण', 'GST rate (%)': 'GST दर (%)', 'GST taxability': 'GST कर योग्यता', 'Taxability': 'कर योग्यता',
    'Type of supply': 'आपूर्ति का प्रकार', 'Type of Supply': 'आपूर्ति का प्रकार', 'Type of tax (GST)': 'कर का प्रकार (GST)', 'GST Tax Type': 'GST कर प्रकार',
    'Tax Analysis': 'कर विश्लेषण', 'Tax Amount': 'कर राशि', 'Total Tax': 'कुल कर', 'Taxable Amount': 'कर योग्य राशि', 'Taxable Value': 'कर योग्य मूल्य',
    'Invoice Value': 'चालान मूल्य', 'Invoice Amount': 'चालान राशि', 'Eff. Rate': 'प्रभावी दर', 'Cess': 'उपकर', 'Cess (%)': 'उपकर (%)', 'Cess per unit': 'उपकर प्रति इकाई',
    'Cess (% of value)': 'उपकर (मूल्य का %)', 'Tax ledgers': 'कर खाते', 'Uncertain Transactions': 'अनिश्चित लेनदेन', 'Uncertain Transactions (GSTR-1)': 'अनिश्चित लेनदेन (GSTR-1)',
    'Uncertain Transactions (GSTR-3B)': 'अनिश्चित लेनदेन (GSTR-3B)', 'Document Summary': 'दस्तावेज़ सारांश', 'Nature of document': 'दस्तावेज़ की प्रकृति',
    'HSN/SAC Summary': 'HSN/SAC सारांश', 'Recompute GST': 'GST पुनः गणना करें', 'Export JSON': 'JSON निर्यात', 'Applicable from': 'से लागू',
    'Reverse charge applies': 'रिवर्स चार्ज लागू', 'Reverse charge applies (e.g. GTA)': 'रिवर्स चार्ज लागू (जैसे GTA)', 'Input credit not eligible (sec 17(5))': 'इनपुट क्रेडिट पात्र नहीं (धारा 17(5))',
    'Include in assessable value of items': 'आइटम के निर्धारणीय मूल्य में शामिल करें', 'Trade name (for invoices)': 'व्यापार नाम (चालान के लिए)', 'Periodicity of GSTR-1': 'GSTR-1 की आवधिकता',
    'Exports and SEZ supplies under LUT/Bond': 'LUT/बॉन्ड के तहत निर्यात और SEZ आपूर्ति', 'LUT/Bond number': 'LUT/बॉन्ड संख्या', 'Unit Quantity Code (UQC)': 'इकाई मात्रा कोड (UQC)',
    'Unit Quantity Codes': 'इकाई मात्रा कोड', 'Auto (from party)': 'स्वतः (पार्टी से)', 'JSON for the GST offline tool / portal': 'GST ऑफ़लाइन टूल / पोर्टल के लिए JSON',
    'GST return JSON (GSTR-1 / GSTR-3B on screen)': 'GST रिटर्न JSON (स्क्रीन पर GSTR-1 / GSTR-3B)', 'Print Configuration': 'प्रिंट विन्यास', 'Declaration text': 'घोषणा पाठ',
    'Set company logo': 'कंपनी लोगो सेट करें', 'Remove company logo': 'कंपनी लोगो हटाएं', 'TDS Reports': 'TDS रिपोर्ट', 'e-Invoice / e-Way Bill': 'ई-चालान / ई-वे बिल',
    // v0.7: security, audit, data, server, languages
    'Security': 'सुरक्षा', 'Security Control': 'सुरक्षा नियंत्रण', 'Users and Passwords': 'उपयोगकर्ता और पासवर्ड', 'Users': 'उपयोगकर्ता', 'Roles': 'भूमिकाएं',
    'Role': 'भूमिका', 'Types of Security': 'सुरक्षा के प्रकार', 'Password Policy': 'पासवर्ड नीति', 'Change Password': 'पासवर्ड बदलें', 'Change User': 'उपयोगकर्ता बदलें',
    'Log Out': 'लॉग आउट', 'Login': 'लॉग इन', 'Log In': 'लॉग इन', 'Login History': 'लॉगिन इतिहास', 'Password': 'पासवर्ड', 'User name': 'उपयोगकर्ता नाम',
    'Period Lock': 'अवधि लॉक', 'Override Period Lock': 'अवधि लॉक ओवरराइड', 'Lock vouchers up to': 'इस तिथि तक वाउचर लॉक करें', 'Encrypt Company Data': 'कंपनी डेटा एन्क्रिप्ट करें',
    'Remove Encryption': 'एन्क्रिप्शन हटाएं', 'Encryption': 'एन्क्रिप्शन', 'Deleted Vouchers': 'हटाए गए वाउचर', 'Changes': 'परिवर्तन', 'Field': 'क्षेत्र',
    'Old Value': 'पुराना मूल्य', 'New Value': 'नया मूल्य', 'Machine': 'मशीन', 'Verify Edit Log': 'संपादन लॉग सत्यापित करें', 'Split Company Data': 'कंपनी डेटा विभाजित करें',
    'Group Company': 'समूह कंपनी', 'Create Group Company': 'समूह कंपनी बनाएं', 'Member companies': 'सदस्य कंपनियां', 'Scheduled Backup': 'निर्धारित बैकअप',
    'Change Data Path': 'डेटा पथ बदलें', 'Server': 'सर्वर', 'Connect to Server': 'सर्वर से जुड़ें', 'Run as Server': 'सर्वर के रूप में चलाएं', 'Server Status': 'सर्वर स्थिति',
    'Disconnect': 'डिस्कनेक्ट करें', 'Language': 'भाषा', 'Display Language': 'प्रदर्शन भाषा', 'Data Entry Language': 'डेटा प्रविष्टि भाषा', 'English': 'अंग्रेज़ी', 'Hindi': 'हिन्दी',
    'Accounting Masters': 'लेखा मास्टर्स',
    'Actions': 'क्रियाएं',
    'Administrator': 'प्रशासक',
    'Administrator name': 'प्रशासक का नाम',
    'Allow': 'अनुमति',
    'Allow / Deny': 'अनुमति / निषेध',
    'Allow or Deny': 'अनुमति या निषेध',
    'Allowed': 'अनुमत',
    'Amount': 'राशि',
    'Amount Chargeable (in words)': 'देय राशि (शब्दों में)',
    'Anything not listed is': 'जो सूची में नहीं है वह',
    'Authorised Signatory': 'अधिकृत हस्ताक्षरकर्ता',
    'Back Up Now': 'अभी बैकअप लें',
    'Back up automatically': 'स्वतः बैकअप लें',
    'Back-dated Entries': 'पिछली तिथि की प्रविष्टियां',
    'Batches': 'बैच',
    'Change data path and copy companies there': 'डेटा पथ बदलें और कंपनियां वहां कॉपी करें',
    'Choose Folder': 'फ़ोल्डर चुनें',
    'Closing balance': 'अंतिम शेष',
    'Companies (user@company)': 'कंपनियां (उपयोगकर्ता@कंपनी)',
    'Companies in data folder': 'डेटा फ़ोल्डर में कंपनियां',
    'Components used to make the quantity below': 'नीचे दी गई मात्रा बनाने में प्रयुक्त घटक',
    'Connect': 'जुड़ें',
    'Connect by Address': 'पते से जुड़ें',
    'Containing': 'जिसमें हो',
    'Create Role': 'भूमिका बनाएं',
    'Create User': 'उपयोगकर्ता बनाएं',
    'Current Date': 'वर्तमान तिथि',
    'Current password': 'वर्तमान पासवर्ड',
    'Date of Last Entry': 'अंतिम प्रविष्टि की तिथि',
    'Declaration': 'घोषणा',
    'Default': 'डिफ़ॉल्ट',
    'Denied': 'निषिद्ध',
    'Deny': 'निषेध',
    'Disabled': 'निष्क्रिय',
    'Encryption password': 'एन्क्रिप्शन पासवर्ड',
    'Every (hours)': 'हर (घंटे)',
    'Filter': 'फ़िल्टर',
    'Financial year from': 'वित्तीय वर्ष आरंभ',
    'Find Servers on the Network': 'नेटवर्क पर सर्वर खोजें',
    'Godown-wise': 'गोदाम-वार',
    'Group Company Creation': 'समूह कंपनी निर्माण',
    'Inventory Masters': 'स्टॉक मास्टर्स',
    'Keep the latest (backups)': 'नवीनतम रखें (बैकअप)',
    'Last Login': 'अंतिम लॉगिन',
    'Last backup': 'अंतिम बैकअप',
    'LedgerKey Servers': 'लेजरकी सर्वर',
    'List of Masters': 'मास्टर्स की सूची',
    'Lock for (minutes)': 'लॉक अवधि (मिनट)',
    'Lock user after failed attempts (0 = never)': 'असफल प्रयासों के बाद उपयोगकर्ता लॉक करें (0 = कभी नहीं)',
    'Log out after idle minutes (0 = never)': 'निष्क्रिय मिनटों के बाद लॉग आउट (0 = कभी नहीं)',
    'Machine / Company': 'मशीन / कंपनी',
    'Minimum length': 'न्यूनतम लंबाई',
    'Multi-user over the office network': 'कार्यालय नेटवर्क पर बहु-उपयोगकर्ता',
    'Must change password at next login': 'अगले लॉगिन पर पासवर्ड बदलना होगा',
    'Must contain a digit': 'अंक होना चाहिए',
    'Must contain a letter': 'अक्षर होना चाहिए',
    'Must contain a symbol': 'चिह्न होना चाहिए',
    'Name of Company': 'कंपनी का नाम',
    'Name of group company': 'समूह कंपनी का नाम',
    'Name of role': 'भूमिका का नाम',
    'Narration': 'विवरण',
    'New password': 'नया पासवर्ड',
    'No companies yet. Press C to create one.': 'अभी कोई कंपनी नहीं। बनाने के लिए C दबाएं।',
    'No stock': 'स्टॉक नहीं',
    'Note': 'टिप्पणी',
    'Objects': 'वस्तुएं',
    'Open the data folder': 'डेटा फ़ोल्डर खोलें',
    'Optional': 'वैकल्पिक',
    'Order No(s).': 'ऑर्डर सं.',
    'Password expires after (days, 0 = never)': 'पासवर्ड समाप्ति (दिन, 0 = कभी नहीं)',
    'Port': 'पोर्ट',
    'Price levels': 'मूल्य स्तर',
    'Rates': 'दरें',
    'Reason': 'कारण',
    'Refresh': 'ताज़ा करें',
    'Repeat new password': 'नया पासवर्ड दोहराएं',
    'Repeat password': 'पासवर्ड दोहराएं',
    'Reset to the default folder': 'डिफ़ॉल्ट फ़ोल्डर पर वापस जाएं',
    'Result': 'परिणाम',
    'Rules': 'नियम',
    'Server (LAN): run, find, connect': 'सर्वर (LAN): चलाएं, खोजें, जुड़ें',
    'Server address': 'सर्वर पता',
    'Server name': 'सर्वर का नाम',
    'Since': 'से',
    'Split from': 'से विभाजित करें',
    'Statutory': 'वैधानिक',
    'Statutory Masters': 'वैधानिक मास्टर्स',
    'This computer': 'यह कंप्यूटर',
    'This is a computer generated document.': 'यह कंप्यूटर द्वारा बनाया गया दस्तावेज़ है।',
    'Transactions': 'लेनदेन',
    'Utilities': 'उपयोगिताएं',
    'Verify': 'सत्यापित करें',
    'Voucher History': 'वाउचर इतिहास',
    'Voucher not found.': 'वाउचर नहीं मिला।',
    'Welcome to LedgerKey': 'लेजरकी में आपका स्वागत है',
    'Which': 'कौन सा',
    'No Vouchers Entered': 'कोई वाउचर दर्ज नहीं',
    'Server (LAN)': 'सर्वर (LAN)',
    'Run as Server': 'सर्वर के रूप में चलाएं',
    'Stop Server': 'सर्वर बंद करें',
    'Server Status': 'सर्वर स्थिति',
    'Find Servers': 'सर्वर खोजें',
    'Create Group Company': 'समूह कंपनी बनाएं',
    'Security Control': 'सुरक्षा नियंत्रण',
    'Change User': 'उपयोगकर्ता बदलें',
    'Language (Ctrl+K / Ctrl+W)': 'भाषा (Ctrl+K / Ctrl+W)',
    'Split Company Data': 'कंपनी डेटा विभाजित करें',
    'Scheduled Backup': 'निर्धारित बैकअप',
    'Connect to Server': 'सर्वर से जुड़ें',
    'Enable Security Control': 'सुरक्षा नियंत्रण चालू करें',
    'Types of Security (Roles)': 'सुरक्षा के प्रकार (भूमिकाएं)',
    'Disable Security Control': 'सुरक्षा नियंत्रण बंद करें',
    'Change Encryption Password': 'एन्क्रिप्शन पासवर्ड बदलें',
    'User Creation': 'उपयोगकर्ता निर्माण',
    'User Alteration': 'उपयोगकर्ता परिवर्तन',
    'Role Creation': 'भूमिका निर्माण',
    'Role Alteration': 'भूमिका परिवर्तन',
    'Edit Log is on (it cannot be switched off)': 'संपादन लॉग चालू है (इसे बंद नहीं किया जा सकता)',
    'Enable Edit Log (cannot be switched off once on)': 'संपादन लॉग चालू करें (चालू होने के बाद बंद नहीं होगा)',
    'Audit': 'लेखा परीक्षा',
    'Logged in as': 'लॉग इन',
    'e-Invoice': 'ई-चालान',
    'e-Way Bill': 'ई-वे बिल',
    'GST Online Settings': 'GST ऑनलाइन सेटिंग',
    'GST Online Log': 'GST ऑनलाइन लॉग',
    'GSTR-2B Reconciliation': 'GSTR-2B मिलान',
    'GSTR-2B Reconciliation (IMS)': 'GSTR-2B मिलान (IMS)',
    'TDS/TCS Details': 'TDS/TCS विवरण', 'TDS and TCS Details': 'TDS और TCS विवरण', 'TDS/TCS Reports': 'TDS/TCS रिपोर्ट', 'TDS and TCS': 'TDS और TCS',
    'TDS/TCS Deductions': 'TDS/TCS कटौतियां', 'TDS/TCS Payable': 'TDS/TCS देय', 'TDS/TCS Challans': 'TDS/TCS चालान', 'TDS/TCS Quarterly Statement': 'TDS/TCS तिमाही विवरणी',
    'TDS Nature of Payment': 'TDS भुगतान की प्रकृति', 'Nature of Payment': 'भुगतान की प्रकृति', 'TDS/TCS Short Deduction': 'TDS/TCS कम कटौती', 'Short Deduction and Interest': 'कम कटौती और ब्याज',
    'Deductions and Collections': 'कटौतियां और संग्रह', 'Payable (month-wise)': 'देय (मासिक)', 'Challans': 'चालान', 'Quarterly Statements': 'तिमाही विवरणियां',
    'Enable tax deducted at source (TDS)': 'स्रोत पर कर कटौती (TDS) चालू करें', 'Enable tax collected at source (TCS)': 'स्रोत पर कर संग्रह (TCS) चालू करें',
    'Is TDS deductable': 'क्या TDS कटौती योग्य है', 'Is TCS applicable': 'क्या TCS लागू है', 'Deductee type': 'कटौतीकर्ता प्रकार', 'Type of deductor': 'कटौतीकर्ता का प्रकार',
    'Nature of payment (default)': 'भुगतान की प्रकृति (डिफ़ॉल्ट)', 'TDS/TCS nature of payment': 'TDS/TCS भुगतान की प्रकृति', 'Type of duty (TDS/TCS)': 'शुल्क का प्रकार (TDS/TCS)',
    'Lower/nil deduction certificate': 'कम/शून्य कटौती प्रमाणपत्र', 'Certificate no.': 'प्रमाणपत्र संख्या', 'Person responsible for deduction': 'कटौती के लिए जिम्मेदार व्यक्ति',
    'Statutory Payment': 'वैधानिक भुगतान', 'Challan details': 'चालान विवरण', 'Mark Filed': 'दाखिल चिह्नित करें', 'Export CSV': 'CSV निर्यात', 'Quarter': 'तिमाही', 'Statement': 'विवरणी',
    'e-Filing Portal': 'ई-फाइलिंग पोर्टल', 'Deducted': 'काटा गया', 'Taxable': 'कर योग्य', 'Short Only': 'केवल कम', 'All Lines': 'सभी पंक्तियां', 'Interest (est.)': 'ब्याज (अनुमान)',
    'Banking': 'बैंकिंग', 'Bank Reconciliation': 'बैंक मिलान', 'Import Bank Statement': 'बैंक विवरण आयात', 'Statement Lines': 'विवरण पंक्तियां', 'Bank Statement Lines': 'बैंक विवरण पंक्तियां',
    'Cheque Register': 'चेक रजिस्टर', 'Post-dated Cheques': 'आगे की तारीख के चेक', 'Cheque Printing': 'चेक प्रिंटिंग', 'Deposit Slip': 'जमा पर्ची', 'Payment Advice': 'भुगतान सूचना',
    'e-Payments': 'ई-भुगतान', 'Banking Settings': 'बैंकिंग सेटिंग्स', 'Bank Details': 'बैंक विवरण', 'Bank Date': 'बैंक तिथि', 'Import Statement': 'विवरण आयात', 'Auto Match': 'स्वतः मिलान',
    'Open Voucher': 'वाउचर खोलें', 'Balance as per company books': 'कंपनी की बही के अनुसार शेष', 'Balance as per bank': 'बैंक के अनुसार शेष', 'Print Cheque': 'चेक प्रिंट करें', 'Save File': 'फ़ाइल सहेजें',
    'Reconciliation': 'मिलान', 'Cheques and Payments': 'चेक और भुगतान', 'Instrument': 'लिखत', 'Status': 'स्थिति',
    'Dashboard': 'डैशबोर्ड', 'POS Billing': 'POS बिलिंग', 'Payment Reminders': 'भुगतान अनुस्मारक', 'Share Log': 'साझा लॉग', 'E-mail Settings': 'ई-मेल सेटिंग्स', 'Invoice Template': 'इनवॉइस टेम्पलेट',
    'SmartFind': 'स्मार्टफाइंड', 'E-mail': 'ई-मेल', 'WhatsApp': 'व्हाट्सऐप', 'E-mail Selected': 'चुने हुए को ई-मेल करें', 'Payment': 'भुगतान', 'Customer': 'ग्राहक', 'Remove Line': 'पंक्ति हटाएं',
    'Test Connection': 'कनेक्शन जांचें', 'Cash and Bank': 'नकद और बैंक', 'Receivables': 'प्राप्य', 'Payables': 'देय', 'Sales this month': 'इस माह की बिक्री', 'Purchases this month': 'इस माह की खरीद',
    'Top overdue debtors': 'सबसे अधिक बकाया देनदार', 'Today': 'आज', 'Closing stock': 'अंतिम स्टॉक', 'Add Logo': 'लोगो जोड़ें', 'Signature': 'हस्ताक्षर', 'Watermark Image': 'वॉटरमार्क चित्र',
    'MSME Payables': 'MSME देय',
    'MSME Payables (15/45 days)': 'MSME देय (15/45 दिन)',
    'MSME Year-end Check': 'MSME वर्षांत जांच',
    'Notifications': 'सूचनाएं',
    'Open GST Portal': 'GST पोर्टल खोलें',
    'GST Portal': 'GST पोर्टल',
    'Transport Details': 'परिवहन विवरण',
    'Transport Details (e-Way Bill)': 'परिवहन विवरण (ई-वे बिल)',
    'e-Invoice Details': 'ई-चालान विवरण',
    'GSTR-9 Annual Return': 'GSTR-9 वार्षिक रिटर्न',
    'Upload to Portal': 'पोर्टल पर अपलोड करें',
    'File Return': 'रिटर्न दाखिल करें',
    'Mark as Filed': 'दाखिल के रूप में चिह्नित करें',
    'Generate All Pending': 'सभी लंबित बनाएं',
    'e-Invoice Actions': 'ई-चालान क्रियाएं',
    'e-Way Bill Actions': 'ई-वे बिल क्रियाएं',
    'Export Pending JSON': 'लंबित JSON निर्यात करें',
    'Import IRN File': 'IRN फ़ाइल आयात करें',
    'Import EWB Numbers': 'EWB नंबर आयात करें',
    'Import GSTR-2B': 'GSTR-2B आयात करें',
    'Export IMS Actions': 'IMS क्रियाएं निर्यात करें',
    'Settings': 'सेटिंग',
    'Retry Queue Now': 'कतार अभी पुनः भेजें',
    'Remove Failed': 'असफल हटाएं',
    'Year-end Check': 'वर्षांत जांच',
    'All Bills': 'सभी बिल',
    'Unpaid Only': 'केवल अदत्त',
    'Udyam Portal': 'उद्यम पोर्टल',
    'MSME Details': 'MSME विवरण',
    'MSME (Udyam) type': 'MSME (उद्यम) प्रकार',
    'Udyam registration no.': 'उद्यम पंजीकरण सं.',
    'Activity': 'गतिविधि',
    'Credit days in written agreement (max 45)': 'लिखित अनुबंध में क्रेडिट दिन (अधिकतम 45)',
    'e-Invoicing applicable': 'ई-चालान लागू',
    'e-Way bills applicable': 'ई-वे बिल लागू',
    'Connect through': 'इसके माध्यम से जुड़ें',
    'Approximate distance (km)': 'अनुमानित दूरी (किमी)',
    'Vehicle number (Part-B)': 'वाहन संख्या (भाग-B)',
    'Transporter': 'परिवहनकर्ता',
    'Transporter name': 'परिवहनकर्ता का नाम',
    'Mode': 'माध्यम',
    'Over-dimensional cargo': 'अधिक आयाम वाला माल',
    'Generate e-Invoice': 'ई-चालान बनाएं',
    'Cancel e-Invoice': 'ई-चालान रद्द करें',
    'Generate e-Way Bill': 'ई-वे बिल बनाएं',
    'Cancel e-Way Bill': 'ई-वे बिल रद्द करें',
    'Extend Validity': 'वैधता बढ़ाएं',
    'Update Part-B (vehicle)': 'भाग-B अपडेट करें (वाहन)',
    'Supplier': 'आपूर्तिकर्ता',
    'Supplier / Bill': 'आपूर्तिकर्ता / बिल',
    'Due Date': 'देय तिथि',
    'Paid On': 'भुगतान तिथि',
    'Unpaid': 'अदत्त',
    'Invoice No.': 'चालान सं.',
    'In the books': 'बहियों में',
    'Table': 'तालिका',
    'Online': 'ऑनलाइन',
    'Voucher': 'वाउचर',
    'Time': 'समय',
    'Document': 'दस्तावेज़',
    'This line has no details to expand': 'इस पंक्ति में खोलने के लिए विवरण नहीं है'
  };
  const DICTS = { hi: HI };
  const LANGS = [{ code: 'en', name: 'English', native: 'English' }, { code: 'hi', name: 'Hindi', native: 'हिन्दी' }];

  /** Translate one interface string. Unknown strings stay in English (as Tally does). */
  function t(s, lang) {
    const d = DICTS[lang]; if (!d || typeof s !== 'string') return s;
    if (d[s] !== undefined) return d[s];
    const trimmed = s.trim(); if (!trimmed) return s;
    if (d[trimmed] !== undefined) return s.replace(trimmed, d[trimmed]);
    const colon = /^(.*?)(\s*:\s*)$/.exec(trimmed); // "Name :" → "नाम :"
    if (colon && d[colon[1]] !== undefined) return s.replace(trimmed, d[colon[1]] + colon[2]);
    const paren = /^(.+?) (\(.+\))$/.exec(trimmed); // "Delete (Alt+D)" when only "Delete" is known
    if (paren && d[paren[1]] !== undefined) return s.replace(trimmed, d[paren[1]] + ' ' + paren[2]);
    return s;
  }

  // ---------------------------------------------------------------- Hindi phonetic transliteration
  const V = { a: ['अ', ''], aa: ['आ', 'ा'], A: ['आ', 'ा'], i: ['इ', 'ि'], ii: ['ई', 'ी'], I: ['ई', 'ी'], ee: ['ई', 'ी'], u: ['उ', 'ु'], uu: ['ऊ', 'ू'], U: ['ऊ', 'ू'],
    oo: ['ऊ', 'ू'], RRi: ['ऋ', 'ृ'], 'R^i': ['ऋ', 'ृ'], e: ['ए', 'े'], ai: ['ऐ', 'ै'], o: ['ओ', 'ो'], au: ['औ', 'ौ'] };
  const C = { k: 'क', kh: 'ख', g: 'ग', gh: 'घ', ch: 'च', chh: 'छ', Ch: 'छ', j: 'ज', jh: 'झ', T: 'ट', Th: 'ठ', D: 'ड', Dh: 'ढ', N: 'ण', t: 'त', th: 'थ',
    d: 'द', dh: 'ध', n: 'न', p: 'प', ph: 'फ', f: 'फ़', b: 'ब', bh: 'भ', m: 'म', y: 'य', r: 'र', l: 'ल', v: 'व', w: 'व', sh: 'श', Sh: 'ष', shh: 'ष', s: 'स', h: 'ह',
    x: 'क्ष', ksh: 'क्ष', GY: 'ज्ञ', gy: 'ज्ञ', z: 'ज़', q: 'क़', K: 'ख़', G: 'ग़', '.D': 'ड़', '.Dh': 'ढ़' };
  const MARK = { M: 'ं', '.n': 'ं', H: 'ः', '.N': 'ँ', '.a': 'ऽ' };
  const TOKENS = Object.keys(V).map(k => [k, 'v']).concat(Object.keys(C).map(k => [k, 'c']), Object.keys(MARK).map(k => [k, 'm'])).sort((a, b) => b[0].length - a[0].length);
  const VIRAMA = '्';
  /** Transliterate Latin text to Devanagari, word by word. Non-letters pass through. */
  function translitHi(text) {
    let out = '', i = 0, afterC = false;
    let s = String(text);
    while (i < s.length) {
      let tok = null;
      for (const [k, kind] of TOKENS) if (s.startsWith(k, i)) { tok = [k, kind]; break; }
      if (!tok && /[A-Z]/.test(s[i])) { s = s.slice(0, i) + s[i].toLowerCase() + s.slice(i + 1); continue; } // "Raam" reads as "raam"
      if (!tok) { out += s[i]; afterC = false; i++; continue; }
      const [k, kind] = tok;
      if (kind === 'c') { if (afterC) out += VIRAMA; out += C[k]; afterC = true; }
      else if (kind === 'v') { out += afterC ? V[k][1] : V[k][0]; afterC = false; }
      else { out += MARK[k]; afterC = false; }
      i += k.length;
    }
    return out;
  }
  const hasLatin = s => /[A-Za-z]/.test(s);

  const I18n = {
    LANGS, DICTS, t, translitHi, hasLatin,
    lang: 'en', entryLang: 'en',
    tr(s) { return t(s, this.lang); },
    /** Transliterate the word that ends at `caret` in `value`. Returns { value, caret }. */
    translitLastWord(value, caret) {
      const before = value.slice(0, caret), after = value.slice(caret);
      const m = /([A-Za-z.^~]+)$/.exec(before);
      if (!m) return { value, caret };
      const word = translitHi(m[1]);
      const nb = before.slice(0, before.length - m[1].length) + word;
      return { value: nb + after, caret: nb.length };
    }
  };

  // ---------------------------------------------------------------- DOM: translate interface text as it appears
  if (typeof document !== 'undefined') {
    const ORIG = '__lkOrig';
    const SKIP = new Set(['INPUT', 'TEXTAREA', 'SCRIPT', 'STYLE']);
    const skipNode = n => { const p = n.parentElement; return !p || SKIP.has(p.tagName) || p.closest('[data-notr]'); };
    function trText(n) {
      if (skipNode(n)) return;
      const cur = n.nodeValue;
      if (I18n.lang === 'en') { if (n[ORIG] !== undefined && cur === n[ORIG + 'T']) n.nodeValue = n[ORIG]; return; }
      const src = n[ORIG] !== undefined && cur === n[ORIG + 'T'] ? n[ORIG] : cur;
      const tx = t(src, I18n.lang);
      if (tx !== src) { n[ORIG] = src; n[ORIG + 'T'] = tx; if (cur !== tx) n.nodeValue = tx; }
    }
    function walk(rootEl) {
      if (!rootEl) return;
      if (rootEl.nodeType === 3) { trText(rootEl); return; }
      const w = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
      let n; while ((n = w.nextNode())) trText(n);
      if (rootEl.querySelectorAll) for (const el of rootEl.querySelectorAll('[placeholder],[title]')) {
        for (const a of ['placeholder', 'title']) {
          const v = el.getAttribute(a); if (!v) continue;
          const key = ORIG + a; const src = el[key] !== undefined && v === el[key + 'T'] ? el[key] : v;
          const tx = I18n.lang === 'en' ? src : t(src, I18n.lang);
          if (tx !== v) { el[key] = src; el[key + 'T'] = tx; el.setAttribute(a, tx); }
        }
      }
    }
    let obs = null;
    I18n.apply = function () {
      document.documentElement.lang = this.lang;
      document.body.classList.toggle('lang-hi', this.lang === 'hi');
      walk(document.body);
      if (this.lang !== 'en' && !obs) {
        obs = new MutationObserver(list => {
          for (const m of list) {
            if (m.type === 'characterData') trText(m.target);
            else for (const n of m.addedNodes) walk(n);
          }
        });
        obs.observe(document.body, { childList: true, subtree: true, characterData: true });
      } else if (this.lang === 'en' && obs) { obs.disconnect(); obs = null; }
    };
    I18n.setLang = function (code) { this.lang = DICTS[code] || code === 'en' ? code : 'en'; this.apply(); };
    I18n.setEntryLang = function (code) { this.entryLang = code === 'hi' ? 'hi' : 'en'; document.body.classList.toggle('entry-hi', this.entryLang === 'hi'); };
    // data-entry transliteration: when a word ends (space, Enter, Tab, punctuation) in a text field marked data-tl
    document.addEventListener('keydown', e => {
      if (I18n.entryLang !== 'hi' || e.ctrlKey || e.altKey || e.metaKey) return;
      const el = e.target;
      if (!el || el.tagName !== 'INPUT' || !el.hasAttribute('data-tl') || el.readOnly) return;
      if (![' ', 'Enter', 'Tab', ',', '/', '-', '(', ')'].includes(e.key)) return;
      const caret = el.selectionStart === null ? el.value.length : el.selectionStart;
      const r = I18n.translitLastWord(el.value, caret);
      if (r.value !== el.value) { el.value = r.value; el.setSelectionRange(r.caret, r.caret); el.dispatchEvent(new Event('input', { bubbles: true })); }
    }, true);
  }

  root.I18n = I18n;
  if (typeof module !== 'undefined' && module.exports) module.exports = I18n;
})(typeof globalThis !== 'undefined' ? globalThis : this);
