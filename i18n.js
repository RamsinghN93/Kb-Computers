// Tamil / English switch for the shop page.
// The page is written in English. When Tamil is chosen, every piece of text that has a
// Tamil version below is swapped, including text the shop adds later (cart, product
// pages, order results), and swapped back when English is chosen again.
// Product names, prices, IDs and town names are left as they are.
(function () {
  "use strict";
  const KEY = "kb_lang";

  const TA = {
    // Header, hero, highlights
    "Shop": "கடை",
    "Track order": "ஆர்டர் நிலை",
    "Payments": "பணம் செலுத்துதல்",
    "Repairs": "ரிப்பேர்",
    "Services": "சேவைகள்",
    "Contact": "தொடர்பு",
    "Cart": "கார்ட்",
    "Buy computers & parts": "கணினிகள் & உதிரிபாகங்களை",
    "online": "ஆன்லைனில் வாங்குங்கள்",
    ", pick up or get them delivered.": ", கடையில் பெறலாம் அல்லது வீட்டுக்கு டெலிவரி.",
    "Shop real-time stock. Pay with UPI, cards or netbanking, or choose cash on delivery or pay at the shop. Track every order and repair with one ID.":
      "நேரடி ஸ்டாக் பார்த்து வாங்குங்கள். UPI, கார்டு, நெட்பேங்கிங் மூலம் செலுத்தலாம், அல்லது டெலிவரியில் / கடையில் பணம் கொடுக்கலாம். ஒவ்வொரு ஆர்டரையும் ரிப்பேரையும் ஒரே எண்ணில் கண்காணிக்கலாம்.",
    "Remember my details on this phone for next time": "அடுத்த முறைக்காக என் விவரங்களை இந்த போனில் நினைவில் வை",
    "Forget saved details": "சேமித்த விவரங்களை நீக்கு",
    "Deliver to a saved address": "சேமித்த முகவரிக்கு டெலிவரி",
    "+ Use a new address": "+ புதிய முகவரி",
    "Remove this address": "இந்த முகவரியை நீக்கு",
    "Shop now": "இப்போதே வாங்குங்கள்",
    "Repair a device": "ரிப்பேர் கொடுக்க",
    "Live stock levels": "நேரடி ஸ்டாக் நிலவரம்",
    "Live stock · order online in minutes": "நேரடி ஸ்டாக் · சில நிமிடங்களில் ஆர்டர்",
    "Home delivery across Tamil Nadu, or pick-up": "தமிழ்நாடு முழுவதும் டெலிவரி, அல்லது கடையில் பெறலாம்",
    "UPI, cards, netbanking": "UPI, கார்டு, நெட்பேங்கிங்",
    "Cash on delivery available": "டெலிவரியில் பணம் செலுத்தலாம்",
    "Shop at a glance": "கடை ஒரு பார்வையில்",
    "Items listed": "மொத்த பொருட்கள்",
    "In stock": "ஸ்டாக்கில் உள்ளது",
    "Low stock": "குறைவான ஸ்டாக்",
    "Add items to your cart.": "பொருட்களை கார்ட்டில் சேருங்கள்.",
    "Choose pick-up or home delivery.": "கடையில் பெறுதல் அல்லது வீட்டு டெலிவரி தேர்வு செய்யுங்கள்.",
    "Pay online, or cash at delivery or pick-up.": "ஆன்லைனில், அல்லது டெலிவரி / கடையில் பணமாக செலுத்துங்கள்.",
    "Track your order with its ID.": "ஆர்டர் எண்ணைக் கொண்டு கண்காணியுங்கள்.",
    "Payment options": "பணம் செலுத்தும் வழிகள்",
    "Credit & debit cards": "கிரெடிட் & டெபிட் கார்டு",
    "Netbanking": "நெட்பேங்கிங்",
    "Wallets": "வாலெட்",
    "Cash on delivery": "டெலிவரியில் பணம்",
    "Pay at shop": "கடையில் பணம்",

    // Shop
    "Products in stock": "ஸ்டாக்கில் உள்ள பொருட்கள்",
    "Stock updates as orders come in. Add items to your cart, then check out.":
      "ஆர்டர் வர வர ஸ்டாக் தானாக மாறும். பொருட்களை கார்ட்டில் சேர்த்து, பிறகு ஆர்டர் செய்யுங்கள்.",
    "Search laptops, SSD, printers…": "லேப்டாப், SSD, பிரிண்டர் தேடுங்கள்…",
    "All": "அனைத்தும்",
    "Recommended": "பரிந்துரை",
    "Price: low to high": "விலை: குறைவு → அதிகம்",
    "Price: high to low": "விலை: அதிகம் → குறைவு",
    "Biggest discount": "அதிக தள்ளுபடி",
    "Name A–Z": "பெயர் A–Z",
    "Add to cart": "கார்ட்டில் சேர்",
    "Add one more": "இன்னும் ஒன்று சேர்",
    "Out of stock": "ஸ்டாக் இல்லை",
    "🔔 Notify me": "🔔 வந்ததும் சொல்லுங்கள்",
    "🔔 Notify me when available": "🔔 ஸ்டாக் வந்ததும் சொல்லுங்கள்",
    "No more stock available": "இதற்கு மேல் ஸ்டாக் இல்லை",
    "Popular": "பிரபலம்",
    "Fast": "வேகம்",
    "Value": "மலிவு",
    "Build": "அசெம்பிள்",
    "Other": "மற்றவை",
    "Share": "பகிர்",
    "About this product": "இந்தப் பொருள் பற்றி",
    "Specifications": "விவரக்குறிப்புகள்",
    "Price includes GST · GST bill provided": "விலையில் GST அடங்கும் · GST பில் தரப்படும்",
    "Questions about this item?": "இந்தப் பொருள் பற்றி சந்தேகமா?",
    "Ask us on WhatsApp": "WhatsApp-ல் கேளுங்கள்",
    "No products match your search.": "உங்கள் தேடலுக்கு பொருட்கள் இல்லை.",

    // Notify me
    "Tell me when it's back": "ஸ்டாக் வந்ததும் சொல்லுங்கள்",
    "Your name": "உங்கள் பெயர்",
    "WhatsApp / mobile number": "WhatsApp / மொபைல் எண்",
    "10-digit number": "10 இலக்க எண்",
    "Notify me": "சொல்லுங்கள்",
    "Close": "மூடு",
    "Please enter your name.": "உங்கள் பெயரை உள்ளிடுங்கள்.",
    "Enter a valid 10-digit mobile number.": "சரியான 10 இலக்க மொபைல் எண்ணை உள்ளிடுங்கள்.",
    "Done! We'll WhatsApp you when it's back in stock.": "சரி! ஸ்டாக் வந்ததும் WhatsApp-ல் தெரிவிப்போம்.",
    "Good news, it's in stock now! You can order it.": "நல்ல செய்தி, இப்போது ஸ்டாக் உள்ளது! ஆர்டர் செய்யலாம்.",

    // Track order
    "Orders": "ஆர்டர்கள்",
    "Order": "ஆர்டர்",
    "Track an order": "ஆர்டரைக் கண்காணிக்க",
    "Enter the order ID you received and the mobile number used at checkout.":
      "உங்களுக்கு வந்த ஆர்டர் எண்ணையும், ஆர்டர் செய்த மொபைல் எண்ணையும் உள்ளிடுங்கள்.",
    "Order ID *": "ஆர்டர் எண் *",
    "Mobile *": "மொபைல் *",
    "No matching order found": "இந்த விவரங்களுக்கு ஆர்டர் இல்லை",
    "Enter a valid order ID and 10-digit mobile number.": "சரியான ஆர்டர் எண்ணும் 10 இலக்க மொபைல் எண்ணும் உள்ளிடுங்கள்.",
    "Payment pending": "பணம் நிலுவையில்",
    "Awaiting UPI payment": "UPI பணத்திற்காக காத்திருக்கிறது",
    "Paid · being prepared": "பணம் பெறப்பட்டது · தயாராகிறது",
    "Paid · our team will contact you": "பணம் பெறப்பட்டது · எங்கள் குழு தொடர்பு கொள்ளும்",
    "Order placed": "ஆர்டர் செய்யப்பட்டது",
    "Packed · ready to ship": "பேக் செய்யப்பட்டது · அனுப்பத் தயார்",
    "Shipped with courier": "கூரியரில் அனுப்பப்பட்டது",
    "Ready for pickup / out for delivery": "கடையில் பெறத் தயார் / டெலிவரிக்கு புறப்பட்டது",
    "Delivered": "டெலிவரி ஆனது",
    "Cancelled": "ரத்து செய்யப்பட்டது",
    "Packed": "பேக் ஆனது",
    "Shipped / Ready": "அனுப்பப்பட்டது / தயார்",
    "Courier:": "கூரியர்:",
    "Consignment no:": "கன்சைன்மெண்ட் எண்:",
    "Paid online": "ஆன்லைனில் செலுத்தப்பட்டது",
    "Paid by UPI": "UPI மூலம் செலுத்தப்பட்டது",
    "Paid in cash": "பணமாக செலுத்தப்பட்டது",
    "Paying by UPI": "UPI மூலம் செலுத்துகிறார்",
    "Pick up at shop": "கடையில் பெறுதல்",
    "Pickup at shop": "கடையில் பெறுதல்",
    "View / print GST bill": "GST பில் பார்க்க / பிரிண்ட்",
    "View / print bill": "பில் பார்க்க / பிரிண்ட்",

    // Repairs
    "Get your device fixed": "உங்கள் சாதனத்தை சரிசெய்யுங்கள்",
    "Create a repair call, bring the device to the shop, and check its status online anytime.":
      "ரிப்பேர் பதிவு செய்து, சாதனத்தை கடைக்குக் கொண்டு வாருங்கள். நிலையை எப்போது வேண்டுமானாலும் ஆன்லைனில் பார்க்கலாம்.",
    "Create the call": "பதிவு செய்யுங்கள்",
    "Describe the problem and get a Call ID.": "பிரச்சனையைச் சொல்லி ஒரு பதிவு எண் பெறுங்கள்.",
    "Bring the device": "சாதனத்தைக் கொண்டு வாருங்கள்",
    "Include the charger and any accessories.": "சார்ஜர் மற்றும் துணைப் பொருட்களையும் கொண்டு வாருங்கள்.",
    "Track the status": "நிலையைப் பாருங்கள்",
    "Use your Call ID and mobile number to check progress.": "பதிவு எண் மற்றும் மொபைல் எண் கொண்டு முன்னேற்றத்தைப் பாருங்கள்.",
    "New repair call": "புதிய ரிப்பேர் பதிவு",
    "Your name *": "உங்கள் பெயர் *",
    "10 digits": "10 இலக்கங்கள்",
    "Device *": "சாதனம் *",
    "e.g. HP 15s laptop": "எ.கா. HP 15s லேப்டாப்",
    "Priority": "முன்னுரிமை",
    "Normal": "சாதாரணம்",
    "Urgent": "அவசரம்",
    "Problem *": "பிரச்சனை *",
    "What is wrong? Any error messages?": "என்ன பிரச்சனை? ஏதேனும் பிழைச் செய்தி வருகிறதா?",
    "Create repair call": "ரிப்பேர் பதிவு செய்",
    "Creating…": "பதிவு செய்கிறது…",
    "Track a repair": "ரிப்பேர் நிலை",
    "Call ID *": "பதிவு எண் *",
    "Check status": "நிலையைப் பார்",
    "Repair call created": "ரிப்பேர் பதிவு செய்யப்பட்டது",
    "Repair call created. Bring the device to the shop.": "ரிப்பேர் பதிவு செய்யப்பட்டது. சாதனத்தை கடைக்குக் கொண்டு வாருங்கள்.",
    "Could not create repair call.": "ரிப்பேர் பதிவு செய்ய முடியவில்லை.",
    "Please enter the device.": "சாதனத்தின் பெயரை உள்ளிடுங்கள்.",
    "Please describe the problem.": "பிரச்சனையை விவரியுங்கள்.",
    "No matching repair call found": "இந்த விவரங்களுக்கு ரிப்பேர் பதிவு இல்லை",
    "Enter a valid Call ID and 10-digit mobile number.": "சரியான பதிவு எண்ணும் 10 இலக்க மொபைல் எண்ணும் உள்ளிடுங்கள்.",
    "Awaiting Accessories": "உதிரிபாகங்களுக்காக காத்திருக்கிறது",
    "In Progress": "வேலை நடக்கிறது",
    "Ready for Pickup": "பெற்றுக்கொள்ளத் தயார்",
    "Completed": "முடிந்தது",

    // Services
    "Sales, repair and support": "விற்பனை, ரிப்பேர் மற்றும் சேவை",
    "Hardware sales": "ஹார்ட்வேர் விற்பனை",
    "New and refurbished laptops, desktops, monitors, UPS and networking gear.":
      "புதிய மற்றும் புதுப்பிக்கப்பட்ட லேப்டாப், டெஸ்க்டாப், மானிட்டர், UPS மற்றும் நெட்வொர்க் சாதனங்கள்.",
    "Laptop & desktop repair": "லேப்டாப் & டெஸ்க்டாப் ரிப்பேர்",
    "Screen, keyboard & battery": "ஸ்கிரீன், கீபோர்டு & பேட்டரி",
    "Motherboard & power issues": "மதர்போர்டு & பவர் பிரச்சனைகள்",
    "Maintenance": "பராமரிப்பு",
    "Cleaning, thermal paste, OS install, driver updates and performance tune-ups.":
      "சுத்தம் செய்தல், தெர்மல் பேஸ்ட், OS நிறுவல், டிரைவர் அப்டேட் மற்றும் வேகம் கூட்டுதல்.",
    "Business support": "வணிக சேவை",
    "Networking, printer and scanner service, and bulk setup for offices and schools.":
      "நெட்வொர்க்கிங், பிரிண்டர் & ஸ்கேனர் சேவை, அலுவலகங்கள் மற்றும் பள்ளிகளுக்கு மொத்த அமைப்பு.",
    "On-site visits": "நேரில் வந்து சேவை",
    "Printer, network and desktop repairs at your home or office.": "உங்கள் வீடு அல்லது அலுவலகத்திலேயே பிரிண்டர், நெட்வொர்க், டெஸ்க்டாப் ரிப்பேர்.",
    "Annual maintenance": "ஆண்டு பராமரிப்பு",
    "Scheduled check-ups and priority support at a fixed yearly cost. Ask for a quote.":
      "நிலையான ஆண்டுக் கட்டணத்தில் வழக்கமான சோதனையும் முன்னுரிமை சேவையும். விலை கேளுங்கள்.",

    // Contact + footer
    "Visit the shop": "கடைக்கு வாருங்கள்",
    "Shop details": "கடை விவரங்கள்",
    "Address:": "முகவரி:",
    "Phone:": "தொலைபேசி:",
    "Hours:": "நேரம்:",
    "Mon–Sat, 9:30 AM – 8:30 PM · Sun by appointment": "திங்கள்–சனி, காலை 9:30 – இரவு 8:30 · ஞாயிறு முன்பதிவில்",
    "📍 Get directions": "📍 வழி காட்டு",
    "⭐ Rate us on Google": "⭐ Google-ல் மதிப்பிடுங்கள்",
    "Quick question?": "சந்தேகமா?",
    "Send the product or device details on WhatsApp and we'll reply quickly.": "பொருள் அல்லது சாதன விவரங்களை WhatsApp-ல் அனுப்புங்கள், விரைவில் பதில் தருவோம்.",
    "Chat on WhatsApp": "WhatsApp-ல் பேசுங்கள்",
    "Online hardware sales, live stock, payments and repairs in Rajapalayam. Home delivery anywhere in Tamil Nadu.":
      "ராஜபாளையத்தில் ஆன்லைன் ஹார்ட்வேர் விற்பனை, நேரடி ஸ்டாக், பணப் பரிவர்த்தனை மற்றும் ரிப்பேர். தமிழ்நாடு முழுவதும் வீட்டு டெலிவரி.",
    "Explore": "பார்வையிட",
    "WhatsApp us": "WhatsApp செய்யுங்கள்",
    "Rajapalayam, Tamil Nadu": "ராஜபாளையம், தமிழ்நாடு",
    "KB Computers. All rights reserved.": "KB Computers. அனைத்து உரிமைகளும் பாதுகாக்கப்பட்டவை.",

    // Cart + checkout
    "Your cart": "உங்கள் கார்ட்",
    "Your cart is empty.": "உங்கள் கார்ட் காலியாக உள்ளது.",
    "Browse the shop": "கடையைப் பாருங்கள்",
    "Remove": "நீக்கு",
    "Delivery fee is added at checkout.": "டெலிவரி கட்டணம் ஆர்டர் செய்யும்போது சேர்க்கப்படும்.",
    "Checkout": "ஆர்டர் செய்ய",
    "Reserve on WhatsApp · pay at shop": "WhatsApp-ல் முன்பதிவு · கடையில் பணம்",
    "Your details, delivery and payment.": "உங்கள் விவரங்கள், டெலிவரி மற்றும் பணம் செலுத்துதல்.",
    "Full name *": "முழுப் பெயர் *",
    "Email (optional)": "மின்னஞ்சல் (விருப்பம்)",
    "How do you want your order?": "ஆர்டரை எப்படிப் பெற விரும்புகிறீர்கள்?",
    "Free · collect from our shop": "இலவசம் · எங்கள் கடையில் பெறுங்கள்",
    "Home delivery": "வீட்டு டெலிவரி",
    "₹100 · free above ₹5,000": "₹100 · ₹5,000-க்கு மேல் இலவசம்",
    "Delivery address *": "டெலிவரி முகவரி *",
    "House no, street, landmark": "வீட்டு எண், தெரு, அடையாளம்",
    "City *": "ஊர் *",
    "Start typing your town…": "உங்கள் ஊரின் பெயரை டைப் செய்யுங்கள்…",
    "PIN code *": "PIN கோடு *",
    "6 digits": "6 இலக்கங்கள்",
    "How do you want to pay?": "எப்படி பணம் செலுத்த விரும்புகிறீர்கள்?",
    "Pay online": "ஆன்லைனில் செலுத்து",
    "UPI · cards · netbanking · wallets": "UPI · கார்டு · நெட்பேங்கிங் · வாலெட்",
    "Pay by UPI": "UPI மூலம் செலுத்து",
    "GPay · PhonePe · Paytm · any UPI app": "GPay · PhonePe · Paytm · எந்த UPI ஆப்பும்",
    "Pay when you collect": "பெறும்போது பணம் செலுத்துங்கள்",
    "Pay the delivery person": "டெலிவரி செய்பவரிடம் பணம் கொடுங்கள்",
    "Items": "பொருட்கள்",
    "Subtotal": "கூட்டுத்தொகை",
    "Delivery": "டெலிவரி",
    "Free": "இலவசம்",
    "Free on this order": "இந்த ஆர்டருக்கு இலவசம்",
    "Total": "மொத்தம்",
    "Place order": "ஆர்டர் செய்",
    "Placing order…": "ஆர்டர் செய்கிறது…",
    "Back to cart": "கார்ட்டுக்குத் திரும்பு",
    "Your payment is secured by Razorpay. We never see your card details.":
      "உங்கள் பணப் பரிவர்த்தனை Razorpay மூலம் பாதுகாக்கப்படுகிறது. உங்கள் கார்டு விவரங்களை நாங்கள் பார்ப்பதில்லை.",
    "Please enter a valid 10-digit mobile number starting with 6-9.": "6-9-ல் தொடங்கும் சரியான 10 இலக்க மொபைல் எண்ணை உள்ளிடுங்கள்.",
    "Please enter a valid email, or leave it empty.": "சரியான மின்னஞ்சலை உள்ளிடுங்கள், அல்லது காலியாக விடுங்கள்.",
    "Please enter the full delivery address.": "முழு டெலிவரி முகவரியை உள்ளிடுங்கள்.",
    "Please enter your town or city.": "உங்கள் ஊரின் பெயரை உள்ளிடுங்கள்.",
    "Please enter a valid 6-digit PIN code.": "சரியான 6 இலக்க PIN கோடை உள்ளிடுங்கள்.",
    "We deliver within Tamil Nadu only. Please check the PIN code.": "தமிழ்நாட்டுக்குள் மட்டுமே டெலிவரி செய்கிறோம். PIN கோடைச் சரிபார்க்கவும்.",
    "Could not place the order.": "ஆர்டர் செய்ய முடியவில்லை.",
    "Could not start payment.": "பணம் செலுத்தத் தொடங்க முடியவில்லை.",
    "Payment cancelled. Your cart is saved.": "பணம் செலுத்துதல் ரத்து செய்யப்பட்டது. உங்கள் கார்ட் சேமிக்கப்பட்டுள்ளது.",
    "Network error. Please try again.": "இணைய பிழை. மீண்டும் முயற்சிக்கவும்.",
    "Network error. Please check your connection and try again.": "இணைய பிழை. இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.",
    "Some items just sold out. Please update your order.": "சில பொருட்கள் இப்போதுதான் விற்றுத் தீர்ந்தன. ஆர்டரை மாற்றவும்.",

    // After ordering
    "Send order details on WhatsApp": "ஆர்டர் விவரங்களை WhatsApp-ல் அனுப்பு",
    "Keeps a copy in your WhatsApp and lets us start on it quickly.": "உங்கள் WhatsApp-ல் ஒரு நகல் இருக்கும், நாங்களும் விரைவில் தொடங்குவோம்.",
    "Done": "சரி",
    "Your order is placed.": "உங்கள் ஆர்டர் செய்யப்பட்டது.",
    "Payment successful.": "பணம் வெற்றிகரமாக செலுத்தப்பட்டது.",
    "Order placed. Pay cash when it is delivered.": "ஆர்டர் செய்யப்பட்டது. டெலிவரி ஆகும்போது பணம் கொடுங்கள்.",
    "Order placed. Pay at the shop when you collect it.": "ஆர்டர் செய்யப்பட்டது. கடையில் பெறும்போது பணம் கொடுங்கள்.",
    "Order reserved. Pay by UPI to confirm it.": "ஆர்டர் முன்பதிவு செய்யப்பட்டது. உறுதிப்படுத்த UPI மூலம் செலுத்துங்கள்.",
    "Order is reserved for you. Scan the QR with any UPI app, or tap the button if you're on your phone.":
      "ஆர்டர் உங்களுக்காக முன்பதிவு செய்யப்பட்டுள்ளது. எந்த UPI ஆப்பிலும் QR-ஐ ஸ்கேன் செய்யுங்கள், அல்லது போனில் இருந்தால் பட்டனைத் தட்டுங்கள்.",
    "is reserved for you. Scan the QR with any UPI app, or tap the button if you're on your phone.":
      "உங்களுக்காக முன்பதிவு செய்யப்பட்டுள்ளது. எந்த UPI ஆப்பிலும் QR-ஐ ஸ்கேன் செய்யுங்கள், அல்லது போனில் இருந்தால் பட்டனைத் தட்டுங்கள்.",
    "Open UPI app": "UPI ஆப்பைத் திற",
    "Paying": "செலுத்த வேண்டியது",
    "Copy UPI ID": "UPI ID நகலெடு",
    "UPI ID copied": "UPI ID நகலெடுக்கப்பட்டது",
    "After paying, enter the 12-digit UPI reference (UTR)": "பணம் செலுத்திய பிறகு, 12 இலக்க UPI குறிப்பு எண்ணை (UTR) உள்ளிடுங்கள்",
    "Send": "அனுப்பு",
    "We check UPI payments by hand, usually within a few hours, then confirm your order. Unpaid orders may be cancelled. Track your order any time with its ID.":
      "UPI பணத்தை சில மணி நேரத்தில் சரிபார்த்து ஆர்டரை உறுதிப்படுத்துவோம். பணம் செலுத்தாத ஆர்டர்கள் ரத்து ஆகலாம். ஆர்டர் எண்ணைக் கொண்டு எப்போது வேண்டுமானாலும் கண்காணிக்கலாம்.",
    "Thanks! We'll confirm your payment shortly.": "நன்றி! உங்கள் பணத்தை விரைவில் உறுதிப்படுத்துவோம்.",
    "The UTR is the 12-digit number shown in your UPI app's payment details.": "UTR என்பது உங்கள் UPI ஆப்பின் பணப் பரிவர்த்தனை விவரத்தில் உள்ள 12 இலக்க எண்.",
    "Could not save the reference. Please try again.": "குறிப்பு எண்ணைச் சேமிக்க முடியவில்லை. மீண்டும் முயற்சிக்கவும்.",

    // Bill
    "Your bill": "உங்கள் பில்",
    "Paper": "காகிதம்",
    "Print / Save PDF": "பிரிண்ட் / PDF சேமி",

    // Home page redesign
    "WhatsApp us": "WhatsApp செய்யுங்கள்",
    "Free delivery above ₹5,000": "₹5,000-க்கு மேல் இலவச டெலிவரி",
    "GST bill on every order": "ஒவ்வொரு ஆர்டருக்கும் GST பில்",
    "All products": "அனைத்துப் பொருட்கள்",
    "Laptops": "லேப்டாப்",
    "Desktops": "டெஸ்க்டாப்",
    "Monitors": "மானிட்டர்",
    "Components": "உதிரிபாகங்கள்",
    "Storage": "ஸ்டோரேஜ்",
    "Peripherals": "துணைச் சாதனங்கள்",
    "Printers": "பிரிண்டர்",
    "Networking": "நெட்வொர்க்கிங்",
    "Power your": "உங்கள் வேலைத்திறனை",
    "productivity": "உயர்த்துங்கள்",
    "Laptops, desktops, parts and accessories from your Rajapalayam computer shop. GST bill on every order, delivery across Tamil Nadu.":
      "உங்கள் ராஜபாளையம் கணினிக் கடையிலிருந்து லேப்டாப், டெஸ்க்டாப், உதிரிபாகங்கள் மற்றும் துணைப் பொருட்கள். ஒவ்வொரு ஆர்டருக்கும் GST பில், தமிழ்நாடு முழுவதும் டெலிவரி.",
    "Book a repair": "ரிப்பேர் பதிவு செய்",
    "Laptops & desktops": "லேப்டாப் & டெஸ்க்டாப்",
    "Components (CPU, RAM, SSD)": "உதிரிபாகங்கள் (CPU, RAM, SSD)",
    "Peripherals & accessories": "துணைச் சாதனங்கள் & பொருட்கள்",
    "Repairs & upgrades": "ரிப்பேர் & அப்கிரேடு",
    "IT support & AMC": "IT சேவை & AMC",
    "Free delivery": "இலவச டெலிவரி",
    "Above ₹5,000 in Tamil Nadu": "தமிழ்நாட்டில் ₹5,000-க்கு மேல்",
    "Secure payments": "பாதுகாப்பான பணம் செலுத்துதல்",
    "Expert support": "நிபுணர் உதவி",
    "GST bill": "GST பில்",
    "On every order": "ஒவ்வொரு ஆர்டருக்கும்",
    "Professional": "தொழில்முறை",
    "IT solutions": "IT சேவைகள்",
    "Sales · Service · AMC": "விற்பனை · சேவை · AMC",
    "On-site and remote support": "நேரிலும் தொலைவிலிருந்தும் உதவி",
    "Hardware upgrades": "ஹார்ட்வேர் அப்கிரேடு",
    "Network setup and support": "நெட்வொர்க் அமைப்பு மற்றும் உதவி",
    "Data backup and recovery": "டேட்டா பேக்அப் மற்றும் மீட்பு",
    "Book a service": "சேவை பதிவு செய்",
    "Top deals": "சிறந்த சலுகைகள்",
    "Popular picks": "பிரபலமானவை",
    "View all": "அனைத்தும் பார்",
    "New stock coming soon.": "புதிய ஸ்டாக் விரைவில் வரும்.",
    "Shop by category": "வகை வாரியாக வாங்குங்கள்",
    "Keyboards & mice": "கீபோர்டு & மவுஸ்",
    "Our services": "எங்கள் சேவைகள்",
    "Keep your systems running at their best": "உங்கள் கணினிகளை சிறப்பாக இயங்க வையுங்கள்",
    "Hardware repair & service": "ஹார்ட்வேர் ரிப்பேர் & சேவை",
    "System upgrade & setup": "சிஸ்டம் அப்கிரேடு & அமைப்பு",
    "AMC (annual maintenance)": "AMC (ஆண்டு பராமரிப்பு)",
    "Networking setup & support": "நெட்வொர்க் அமைப்பு & உதவி",
    "Data backup & recovery": "டேட்டா பேக்அப் & மீட்பு",
    "Know more": "மேலும் அறிய",
    "Genuine products with GST bill": "GST பில்லுடன் உண்மையான பொருட்கள்",
    "Trusted local shop in Rajapalayam": "ராஜபாளையத்தின் நம்பகமான உள்ளூர் கடை",
    "Reliable support": "நம்பகமான சேவை",
    "Contact us": "தொடர்பு கொள்ளுங்கள்",
    "Show all products": "அனைத்துப் பொருட்களையும் காட்டு",
    // Homepage v2
    "Genuine products": "உண்மையான பொருட்கள்",
    "Search for products…": "பொருட்களைத் தேடுங்கள்…",
    "Order & repair status": "ஆர்டர் & ரிப்பேர் நிலை",
    "Home": "முகப்பு",
    "Laptops & notebooks": "லேப்டாப் & நோட்புக்",
    "Desktops & workstations": "டெஸ்க்டாப் & வொர்க்ஸ்டேஷன்",
    "Computer components": "கணினி உதிரிபாகங்கள்",
    "Storage devices": "ஸ்டோரேஜ் சாதனங்கள்",
    "Accessories": "துணைப் பொருட்கள்",
    "Power your world": "உங்கள் உலகை இயக்குங்கள்",
    "with the": "",
    "latest technology": "புதிய தொழில்நுட்பத்துடன்",
    "Accessories & more…": "துணைப் பொருட்கள் & மேலும்…",
    "Laptop or PC not working?": "லேப்டாப் அல்லது PC வேலை செய்யவில்லையா?",
    "Expert": "நிபுணர்",
    "repairs & upgrades": "ரிப்பேர் & அப்கிரேடு",
    "Diagnosis": "பிரச்சனை கண்டறிதல்",
    "Upgrades": "அப்கிரேடு",
    "Data recovery": "டேட்டா மீட்பு",
    "Genuine parts": "உண்மையான உதிரிபாகங்கள்",
    "with": "",
    "Processors & more…": "ப்ராசஸர் & மேலும்…",
    "Shop components": "உதிரிபாகங்கள் வாங்க",
    "Previous slide": "முந்தைய ஸ்லைடு",
    "Next slide": "அடுத்த ஸ்லைடு",
    "Above ₹5,000": "₹5,000-க்கு மேல்",
    "100% genuine": "100% உண்மையானவை",
    "Products with GST bill": "GST பில்லுடன் பொருட்கள்",
    "Fast delivery": "விரைவான டெலிவரி",
    "Across Tamil Nadu": "தமிழ்நாடு முழுவதும்",
    "Always here": "எப்போதும் உதவ",
    "View all categories": "அனைத்து வகைகளும்",
    // Install app + language
    "Install app": "ஆப் நிறுவு",
    "Have an offer code?": "சலுகைக் குறியீடு உள்ளதா?",
    "Apply": "பயன்படுத்து",
    "e.g. DIWALI10": "எ.கா. DIWALI10",
    "Offer": "சலுகை",
    "This offer code isn't valid": "இந்தச் சலுகைக் குறியீடு செல்லாது",
    "This offer has ended": "இந்தச் சலுகை முடிந்துவிட்டது",
    "This offer has been fully used": "இந்தச் சலுகை முழுவதும் பயன்படுத்தப்பட்டுவிட்டது",
    "This offer doesn't apply to this order": "இந்தச் சலுகை இந்த ஆர்டருக்குப் பொருந்தாது",
    "Install": "நிறுவு",
    "KB Computers app": "KB Computers ஆப்",
    "Install it on your phone: quick shopping and tracking": "உங்கள் போனில் நிறுவுங்கள்: விரைவான ஷாப்பிங் மற்றும் கண்காணிப்பு",
    "Not now": "இப்போது வேண்டாம்",
  };

  // Text that contains numbers or names.
  const PATTERNS = [
    [/^In stock \((\d+)\)$/, "ஸ்டாக்கில் உள்ளது ($1)"],
    [/^Only (\d+) left$/, "$1 மட்டுமே உள்ளது"],
    [/^Showing (\d+) of (\d+) products$/, "$2 பொருட்களில் $1 காட்டப்படுகின்றன"],
    [/^(.+) added to cart$/, "$1 கார்ட்டில் சேர்க்கப்பட்டது"],
    [/^(₹[\d,.]+) each$/, "ஒன்றுக்கு $1"],
    [/^Save (₹[\d,.]+) \((\d+)% off\)$/, "$1 சேமிப்பு ($2% தள்ளுபடி)"],
    [/^(\d+)% off$/, "$1% தள்ளுபடி"],
    [/^Order ID: (.+)$/, "ஆர்டர் எண்: $1"],
    [/^Call ID: (.+)$/, "பதிவு எண்: $1"],
    [/^Home delivery · (.+)$/, "வீட்டு டெலிவரி · $1"],
    [/^View details of (.+)$/, "$1 விவரங்கள்"],
    [/^Photo (\d)$/, "படம் $1"],
    [/^Offer (.+) applied: you save (₹[\d,.]+)$/, "சலுகை $1 பயன்படுத்தப்பட்டது: $2 சேமிப்பு"],
    [/^Offer ([A-Z0-9]+)$/, "சலுகை $1"],
    [/^WhatsApp (\+91 [\d ]+)$/, "WhatsApp $1"],
    [/^This offer needs items worth (₹[\d,.]+) or more$/, "இந்தச் சலுகைக்கு $1 அல்லது அதற்கு மேல் பொருட்கள் தேவை"],
  ];

  function toTamil(text) {
    const t = text.replace(/\s+/g, " ").trim();
    if (!t) return null;
    if (Object.prototype.hasOwnProperty.call(TA, t)) return TA[t];
    for (const [re, out] of PATTERNS) if (re.test(t)) return t.replace(re, out);
    return null;
  }

  let lang = "en";
  try { lang = localStorage.getItem(KEY) === "ta" ? "ta" : "en"; } catch (e) { /* private mode */ }

  // English originals, so switching back is exact.
  const origText = new WeakMap();
  const ATTRS = ["placeholder", "aria-label", "title"];
  const origAttr = new WeakMap();

  function doText(node) {
    const cur = node.nodeValue;
    if (lang === "ta") {
      const ta = toTamil(cur);
      if (ta === null) return;
      if (!origText.has(node) || toTamil(origText.get(node)) !== ta) origText.set(node, cur);
      const lead = cur.match(/^\s*/)[0], trail = cur.match(/\s*$/)[0];
      const next = lead + ta + trail;
      if (cur !== next) node.nodeValue = next;
    } else if (origText.has(node)) {
      const en = origText.get(node);
      origText.delete(node);
      if (toTamil(en) !== null && cur !== en) node.nodeValue = en;
    }
  }
  function doAttrs(el) {
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      const saved = origAttr.get(el) || {};
      if (lang === "ta") {
        const ta = toTamil(el.getAttribute(a));
        if (ta === null) continue;
        if (!(a in saved)) saved[a] = el.getAttribute(a);
        origAttr.set(el, saved);
        if (el.getAttribute(a) !== ta) el.setAttribute(a, ta);
      } else if (a in saved) {
        el.setAttribute(a, saved[a]);
        delete saved[a];
      }
    }
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1 || root.closest("script,style,svg,[data-no-translate]")) return;
    doAttrs(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: n => (n.nodeType === 1 && /^(SCRIPT|STYLE|svg)$/i.test(n.nodeName)) || (n.nodeType === 1 && n.hasAttribute("data-no-translate"))
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    let n;
    while ((n = w.nextNode())) n.nodeType === 3 ? doText(n) : doAttrs(n);
  }

  // Text the shop adds or changes later is translated as it appears.
  const observer = new MutationObserver(list => {
    if (lang !== "ta") return;
    for (const m of list) {
      if (m.type === "characterData") doText(m.target);
      else if (m.type === "attributes") doAttrs(m.target);
      else m.addedNodes.forEach(walk);
    }
  });

  function apply() {
    document.documentElement.lang = lang === "ta" ? "ta" : "en";
    document.documentElement.classList.toggle("lang-ta", lang === "ta");
    walk(document.body);
    const btn = document.getElementById("langBtn");
    if (btn) {
      btn.textContent = lang === "ta" ? "English" : "தமிழ்";
      btn.setAttribute("aria-label", lang === "ta" ? "Switch to English" : "தமிழில் பார்க்க");
      origText.delete(btn.firstChild);
    }
  }

  function setLang(next) {
    lang = next === "ta" ? "ta" : "en";
    try { localStorage.setItem(KEY, lang); } catch (e) { /* ignore */ }
    apply();
  }

  function start() {
    const btn = document.getElementById("langBtn");
    if (btn) {
      btn.setAttribute("data-no-translate", "");
      btn.addEventListener("click", () => setLang(lang === "ta" ? "en" : "ta"));
    }
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    apply();
  }

  window.KBLang = { get: () => lang, set: setLang, t: s => (lang === "ta" ? toTamil(s) || s : s) };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
