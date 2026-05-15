/*
 * Voice Input Module for Grandige Angadi
 *
 * Uses the browser Web Speech API for speech-to-text, then applies local,
 * rule-based matching. No paid AI/NLP service is used.
 */

const VoiceInput = (() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
        console.warn('Speech Recognition not supported in this browser.');
        return null;
    }

    let currentRecognition = null;
    let currentBtn = null;
    let currentLang = 'kn-IN';
    let context = {
        products: [],
        categories: [],
        aliases: {},
        recentProductIds: [],
    };

    const aliasMap = {
        'note book': 'notebook',
        'not book': 'notebook',
        'class mate': 'classmate',
        'classmat': 'classmate',
        'cam line': 'camlin',
        'camlin': 'camlin',
        'natraj': 'nataraj',
        'apsara': 'apsara',
        'geometry': 'geometry box',
        'gum': 'glue',
        'fevicol': 'fevicol',
        'chart': 'chart paper',
        'colour': 'color',
        'colors': 'color',
        'sketch': 'sketch pen',
        'scale': 'ruler',
        'rubber': 'eraser',
        'eraser': 'eraser',
    };

    const englishSmall = {
        zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5,
        six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
        eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
        sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
    };

    const englishTens = {
        twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50,
        sixty: 60, seventy: 70, eighty: 80, ninety: 90,
    };

    const kannadaNumbers = {
        '\u0c92\u0c82\u0ca6\u0cc1': 1,
        '\u0c8e\u0cb0\u0ca1\u0cc1': 2,
        '\u0cae\u0cc2\u0cb0\u0cc1': 3,
        '\u0ca8\u0cbe\u0cb2\u0ccd\u0c95\u0cc1': 4,
        '\u0c90\u0ca6\u0cc1': 5,
        '\u0c86\u0cb0\u0cc1': 6,
        '\u0c8f\u0cb3\u0cc1': 7,
        '\u0c8e\u0c82\u0c9f\u0cc1': 8,
        '\u0c92\u0c82\u0cac\u0ca4\u0ccd\u0ca4\u0cc1': 9,
        '\u0cb9\u0ca4\u0ccd\u0ca4\u0cc1': 10,
        '\u0c87\u0caa\u0ccd\u0caa\u0ca4\u0ccd\u0ca4\u0cc1': 20,
        '\u0cae\u0cc2\u0cb5\u0ca4\u0ccd\u0ca4\u0cc1': 30,
        '\u0ca8\u0cb2\u0cb5\u0ca4\u0ccd\u0ca4\u0cc1': 40,
        '\u0c90\u0cb5\u0ca4\u0ccd\u0ca4\u0cc1': 50,
        '\u0c85\u0cb0\u0cb5\u0ca4\u0ccd\u0ca4\u0cc1': 60,
        '\u0c8e\u0caa\u0ccd\u0caa\u0ca4\u0ccd\u0ca4\u0cc1': 70,
        '\u0c8e\u0c82\u0cac\u0ca4\u0ccd\u0ca4\u0cc1': 80,
        '\u0ca4\u0cca\u0c82\u0cac\u0ca4\u0ccd\u0ca4\u0cc1': 90,
        '\u0ca8\u0cc2\u0cb0\u0cc1': 100,
        '\u0cb8\u0cbe\u0cb5\u0cbf\u0cb0': 1000,
    };

    function safeToast(message, type = 'info') {
        if (typeof showToast === 'function') showToast(message, type);
    }

    function setContext(nextContext = {}) {
        context = {
            ...context,
            ...nextContext,
            products: nextContext.products || context.products || [],
            categories: nextContext.categories || context.categories || [],
            aliases: { ...aliasMap, ...(nextContext.aliases || context.aliases || {}) },
        };
    }

    function normalizeText(text) {
        let value = String(text || '')
            .toLowerCase()
            .replace(/[^\p{L}\p{N}. ]+/gu, ' ')
            .replace(/\s+/g, ' ')
            .trim();

        const aliases = { ...aliasMap, ...context.aliases };
        Object.entries(aliases).forEach(([from, to]) => {
            value = value.replace(new RegExp(`\\b${escapeRegExp(from)}\\b`, 'gi'), to);
        });
        return value.trim();
    }

    function escapeRegExp(value) {
        return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    function parseEnglishNumber(text) {
        const cleaned = normalizeText(text)
            .replace(/\brupees?\b|\brs\b|\bquantity\b|\bqty\b|\bpieces?\b|\bprice\b/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

        const direct = cleaned.match(/-?\d+(\.\d+)?/);
        if (direct) return Number(direct[0]);

        const decimalParts = cleaned.split(/\bpoint\b|\bdot\b/);
        const integerWords = decimalParts[0].split(/\s+/).filter(Boolean);
        let total = 0;
        let current = 0;
        let consumed = false;

        integerWords.forEach((word) => {
            if (word in englishSmall) {
                current += englishSmall[word];
                consumed = true;
            } else if (word in englishTens) {
                current += englishTens[word];
                consumed = true;
            } else if (word === 'hundred') {
                current = Math.max(1, current) * 100;
                consumed = true;
            } else if (word === 'thousand') {
                total += Math.max(1, current) * 1000;
                current = 0;
                consumed = true;
            }
        });

        if (!consumed) return null;
        let value = total + current;

        if (decimalParts.length > 1) {
            const decimalDigits = decimalParts[1].split(/\s+/)
                .map((word) => {
                    if (word in englishSmall && englishSmall[word] < 10) return englishSmall[word];
                    if (/^\d$/.test(word)) return word;
                    return null;
                })
                .filter((digit) => digit !== null)
                .join('');
            if (decimalDigits) value = Number(`${value}.${decimalDigits}`);
        }
        return value;
    }

    function parseKannadaNumber(text) {
        const normalized = normalizeText(text);
        const direct = normalized.match(/-?\d+(\.\d+)?/);
        if (direct) return Number(direct[0]);

        let total = 0;
        let found = false;
        Object.entries(kannadaNumbers).forEach(([word, value]) => {
            if (normalized.includes(word)) {
                total += value;
                found = true;
            }
        });
        return found ? total : null;
    }

    function parseNumber(text) {
        const english = parseEnglishNumber(text);
        if (english !== null && !Number.isNaN(english)) return english;
        const kannada = parseKannadaNumber(text);
        if (kannada !== null && !Number.isNaN(kannada)) return kannada;
        return null;
    }

    function parsePhone(text) {
        const digits = String(text || '').replace(/\D/g, '');
        if (digits.length >= 10) return digits.slice(-10);
        return digits;
    }

    function levenshtein(a, b) {
        if (a === b) return 0;
        if (!a.length) return b.length;
        if (!b.length) return a.length;
        const row = Array.from({ length: b.length + 1 }, (_, i) => i);
        for (let i = 1; i <= a.length; i++) {
            let prev = row[0];
            row[0] = i;
            for (let j = 1; j <= b.length; j++) {
                const old = row[j];
                row[j] = Math.min(
                    row[j] + 1,
                    row[j - 1] + 1,
                    prev + (a[i - 1] === b[j - 1] ? 0 : 1)
                );
                prev = old;
            }
        }
        return row[b.length];
    }

    function similarity(a, b) {
        const left = normalizeText(a);
        const right = normalizeText(b);
        if (!left || !right) return 0;
        if (left === right) return 1;
        if (right.includes(left) || left.includes(right)) {
            return Math.min(0.96, Math.min(left.length, right.length) / Math.max(left.length, right.length) + 0.18);
        }

        const leftWords = new Set(left.split(/\s+/));
        const rightWords = new Set(right.split(/\s+/));
        const common = [...leftWords].filter((word) => rightWords.has(word)).length;
        const wordScore = common / Math.max(1, Math.max(leftWords.size, rightWords.size));
        const distance = levenshtein(left, right);
        const editScore = 1 - distance / Math.max(left.length, right.length);
        return Math.max(wordScore, editScore);
    }

    function scoreCandidate(spokenText, candidate) {
        const fields = [
            candidate.label,
            candidate.value,
            candidate.name,
            candidate.name_kn,
            candidate.brand,
            candidate.category,
        ].filter(Boolean);

        let best = 0;
        fields.forEach((field) => {
            best = Math.max(best, similarity(spokenText, field));
        });

        if (candidate.id && context.recentProductIds.includes(candidate.id)) {
            best += 0.06;
        }

        return Math.min(1, best);
    }

    function rankCandidates(spokenAlternatives, candidates) {
        const all = [];
        candidates.forEach((candidate) => {
            let score = 0;
            spokenAlternatives.forEach((spoken) => {
                score = Math.max(score, scoreCandidate(spoken, candidate));
            });
            if (score > 0.35) all.push({ ...candidate, score });
        });
        return all.sort((a, b) => b.score - a.score).slice(0, 5);
    }

    function getProducts() {
        if (context.products.length) return context.products;
        if (Array.isArray(window.billingProducts)) return window.billingProducts;
        if (Array.isArray(window.allProducts)) return window.allProducts;
        if (Array.isArray(window.branchProducts)) return window.branchProducts;
        return [];
    }

    function getCategories() {
        const known = new Set(context.categories);
        getProducts().forEach((product) => {
            if (product.category) known.add(product.category);
        });
        return [...known].filter(Boolean);
    }

    function productCandidates() {
        return getProducts().map((product) => ({
            id: product.id || product.product_id,
            value: product.name || product.product_name,
            label: product.name || product.product_name,
            name: product.name || product.product_name,
            name_kn: product.name_kn,
            brand: product.brand,
            category: product.category,
            raw: product,
        })).filter((item) => item.value);
    }

    function categoryCandidates() {
        return getCategories().map((category) => ({
            value: category,
            label: category,
        }));
    }

    function selectCandidates(selectEl) {
        return [...selectEl.options]
            .filter((option) => option.value)
            .map((option) => ({ value: option.value, label: option.textContent }));
    }

    function inferFieldType(el, explicitType) {
        if (explicitType && explicitType !== 'text') return explicitType;
        const idName = `${el.id || ''} ${el.name || ''} ${el.placeholder || ''}`.toLowerCase();
        if (el.tagName === 'SELECT') return 'select';
        if (el.type === 'tel' || idName.includes('phone')) return 'phone';
        if (el.type === 'number' || idName.includes('price') || idName.includes('qty') || idName.includes('quantity') || idName.includes('amount')) return 'number';
        if (idName.includes('category') || idName.includes('ವರ್ಗ')) return 'category';
        if (idName.includes('product') || idName.includes('billingsearch') || idName.includes('searchinput') || idName.includes('ಉತ್ಪನ್ನ')) return 'product';
        return explicitType || 'text';
    }

    function setInputValue(el, value) {
        el.value = value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function clearSuggestions(el) {
        const wrapper = el.closest('.voice-input-wrapper') || el.parentElement;
        wrapper?.querySelector('.voice-suggestions')?.remove();
    }

    function showSuggestions(el, matches, onPick) {
        clearSuggestions(el);
        if (!matches.length) return;
        const wrapper = el.closest('.voice-input-wrapper') || el.parentElement;
        if (!wrapper) return;

        const box = document.createElement('div');
        box.className = 'voice-suggestions';
        matches.slice(0, 3).forEach((match) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'voice-suggestion';
            button.textContent = match.label || match.value;
            button.title = `Confidence ${Math.round(match.score * 100)}%`;
            button.addEventListener('click', () => {
                onPick(match);
                clearSuggestions(el);
            });
            box.appendChild(button);
        });
        wrapper.appendChild(box);
    }

    function applyProductMatch(el, alternatives) {
        const matches = rankCandidates(alternatives, productCandidates());
        if (!matches.length) {
            setInputValue(el, alternatives[0] || '');
            safeToast('No strong product match. Typed the heard text.', 'warning');
            return;
        }
        const best = matches[0];
        if (best.score >= 0.82) {
            setInputValue(el, best.label);
            safeToast(`Voice matched product: ${best.label}`, 'success');
            return;
        }
        setInputValue(el, alternatives[0] || '');
        showSuggestions(el, matches, (match) => setInputValue(el, match.label));
        safeToast('Please choose the matching product suggestion.', 'warning');
    }

    function applyCategoryMatch(el, alternatives) {
        const matches = rankCandidates(alternatives, categoryCandidates());
        if (!matches.length) {
            setInputValue(el, alternatives[0] || '');
            safeToast('No category match found.', 'warning');
            return;
        }
        const best = matches[0];
        if (best.score >= 0.78) {
            setInputValue(el, best.value);
            safeToast(`Voice matched category: ${best.label}`, 'success');
            return;
        }
        setInputValue(el, alternatives[0] || '');
        showSuggestions(el, matches, (match) => setInputValue(el, match.value));
        safeToast('Please choose the category suggestion.', 'warning');
    }

    function applySelectMatch(el, alternatives) {
        const matches = rankCandidates(alternatives, selectCandidates(el));
        if (!matches.length) {
            safeToast('No dropdown option matched.', 'warning');
            return;
        }
        const best = matches[0];
        if (best.score >= 0.72) {
            setInputValue(el, best.value);
            safeToast(`Selected: ${best.label}`, 'success');
            return;
        }
        showSuggestions(el, matches, (match) => setInputValue(el, match.value));
        safeToast('Please choose the closest option.', 'warning');
    }

    function applyVoiceResult(el, fieldType, alternatives) {
        const heard = alternatives[0] || '';
        const type = inferFieldType(el, fieldType);

        if (type === 'number') {
            const number = parseNumber(heard);
            if (number === null) {
                safeToast(`Could not read number from "${heard}"`, 'warning');
                return;
            }
            setInputValue(el, String(number));
            safeToast(`Number: ${number}`, 'success');
            return;
        }

        if (type === 'phone') {
            const phone = parsePhone(heard);
            if (phone.length < 10) {
                setInputValue(el, phone);
                safeToast('Phone number looks incomplete. Please check it.', 'warning');
                return;
            }
            setInputValue(el, phone);
            safeToast(`Phone: ${phone}`, 'success');
            return;
        }

        if (type === 'select') {
            applySelectMatch(el, alternatives);
            return;
        }

        if (type === 'category') {
            applyCategoryMatch(el, alternatives);
            return;
        }

        if (type === 'product') {
            applyProductMatch(el, alternatives);
            return;
        }

        setInputValue(el, heard);
        safeToast(`Heard: "${heard}"`, 'info');
    }

    function stopCurrent() {
        if (currentRecognition) {
            currentRecognition.abort();
            currentRecognition = null;
        }
        if (currentBtn) {
            currentBtn.classList.remove('mic-recording');
            currentBtn = null;
        }
    }

    function startListening(inputElement, micBtn, fieldType = 'text') {
        if (currentBtn === micBtn) {
            stopCurrent();
            return;
        }

        stopCurrent();
        clearSuggestions(inputElement);

        const inferredType = inferFieldType(inputElement, fieldType);
        const recognition = new SpeechRecognition();
        recognition.lang = currentLang;
        recognition.continuous = false;
        recognition.interimResults = inferredType !== 'select';
        recognition.maxAlternatives = 5;

        currentRecognition = recognition;
        currentBtn = micBtn;
        micBtn.classList.add('mic-recording');

        let finalTranscript = '';
        let finalAlternatives = [];

        recognition.onresult = (event) => {
            let interim = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
                const result = event.results[i];
                const transcript = result[0].transcript;
                if (result.isFinal) {
                    finalTranscript += transcript;
                    finalAlternatives = [...result].map((alt) => alt.transcript).filter(Boolean);
                } else {
                    interim += transcript;
                }
            }

            if (interim && !['select', 'category', 'product'].includes(inferredType)) {
                inputElement.value = (finalTranscript + interim).trim();
            }
        };

        recognition.onend = () => {
            micBtn.classList.remove('mic-recording');
            currentRecognition = null;
            currentBtn = null;

            const alternatives = (finalAlternatives.length ? finalAlternatives : [finalTranscript])
                .map((value) => value.trim())
                .filter(Boolean);

            if (alternatives.length) {
                applyVoiceResult(inputElement, inferredType, alternatives);
            }
        };

        recognition.onerror = (event) => {
            micBtn.classList.remove('mic-recording');
            currentRecognition = null;
            currentBtn = null;

            if (event.error === 'no-speech') {
                safeToast('No speech detected. Try again.', 'warning');
            } else if (event.error === 'not-allowed') {
                safeToast('Microphone permission denied.', 'error');
            } else {
                safeToast(`Voice error: ${event.error}`, 'error');
            }
        };

        recognition.start();
        safeToast(currentLang.startsWith('kn') ? 'Speak now in Kannada...' : 'Speak now in English...', 'info');
    }

    function setLanguage(lang) {
        currentLang = lang;
    }

    function getLanguage() {
        return currentLang;
    }

    return {
        startListening,
        stopCurrent,
        setLanguage,
        getLanguage,
        setContext,
        parseNumber,
        parsePhone,
        normalizeText,
        rankCandidates,
    };
})();


function attachMicButton(el, fieldType = 'text') {
    if (!VoiceInput || !el || el.closest('.voice-input-wrapper')) return;

    const wrapper = document.createElement('div');
    wrapper.className = 'voice-input-wrapper';

    el.parentNode.insertBefore(wrapper, el);
    wrapper.appendChild(el);

    const micBtn = document.createElement('button');
    micBtn.type = 'button';
    micBtn.className = 'mic-btn';
    micBtn.title = 'Click to speak';
    micBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>`;
    micBtn.addEventListener('click', (e) => {
        e.preventDefault();
        VoiceInput.startListening(el, micBtn, fieldType);
    });

    wrapper.appendChild(micBtn);
}


function attachVoiceToForm(container) {
    if (!VoiceInput || !container) return;

    container.querySelectorAll('input[type="text"], input[type="search"], textarea').forEach((el) => {
        attachMicButton(el, 'text');
    });

    container.querySelectorAll('input[type="number"]').forEach((el) => {
        attachMicButton(el, 'number');
    });

    container.querySelectorAll('input[type="tel"]').forEach((el) => {
        attachMicButton(el, 'phone');
    });

    container.querySelectorAll('select').forEach((el) => {
        attachMicButton(el, 'select');
    });

    container.querySelectorAll('input[type="date"]').forEach((el) => {
        attachMicButton(el, 'text');
    });
}
