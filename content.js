// content.js
// Evitar múltiplas injeções
if (!window.sbSuperBuscaInjected) {
    window.sbSuperBuscaInjected = true;

    const highlightClass = 'sb-super-busca-highlight';
    let currentTerms = [];
    let matchesList = [];
    let currentMatchIndex = -1;
    let searchRegex = null;
    let originalQueryString = "";

    function escapeRegExp(string) {
        return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    function createDiacriticRegex(string) {
        // Remove acentos da palavra inicial: Ex "térmica" vira "termica"
        const normalized = string.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        let escaped = escapeRegExp(normalized);
        // Expande as vogais e o "c" para suas variações acentuadas, ignorando se a pessoa buscou com ou sem acento
        return escaped
            .replace(/a/gi, "[aáàãâäAÁÀÃÂÄ]")
            .replace(/e/gi, "[eéèêëEÉÈÊË]")
            .replace(/i/gi, "[iíìîïIÍÌÎÏ]")
            .replace(/o/gi, "[oóòõôöOÓÒÕÔÖ]")
            .replace(/u/gi, "[uúùûüUÚÙÛÜ]")
            .replace(/c/gi, "[cçCÇ]");
    }

    function clearHighlights() {
        const marks = document.querySelectorAll(`mark.${highlightClass}`);
        marks.forEach(mark => {
            const parent = mark.parentNode;
            if (parent) {
                parent.replaceChild(document.createTextNode(mark.textContent), mark);
                parent.normalize();
            }
        });
        matchesList = [];
        currentMatchIndex = -1;
        originalQueryString = "";
        currentTerms = [];
        searchRegex = null;
        notifyPopup();
    }

    function notifyPopup() {
        chrome.runtime.sendMessage({
            action: "updateCount",
            current: matchesList.length > 0 ? currentMatchIndex + 1 : 0,
            total: matchesList.length
        }).catch(() => { }); // Ignora erro caso popup não esteja aberto
    }

    function updateActiveHighlight(preventScroll = false) {
        if (matchesList.length === 0) return;

        matchesList.forEach((mark, index) => {
            if (index === currentMatchIndex) {
                mark.style.backgroundColor = '#ff9800'; // Laranja escuro focado
                mark.style.color = '#000';
                mark.style.boxShadow = 'inset 0 0 0 2px #e65100'; // Borda Laranja Forte
                mark.style.zIndex = '999999';

                // Verifica se já está na tela
                const rect = mark.getBoundingClientRect();
                const isVisible = (
                    rect.top >= 100 &&
                    rect.left >= 0 &&
                    rect.bottom <= (window.innerHeight || document.documentElement.clientHeight) - 100 &&
                    rect.right <= (window.innerWidth || document.documentElement.clientWidth)
                );

                if (!isVisible && !preventScroll) {
                    // Rolar mantendo próximo do centro
                    mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
            } else {
                mark.style.backgroundColor = '#ffeb3b'; // Amarelo Padrão Control F
                mark.style.color = '#000';
                mark.style.boxShadow = 'inset 0 0 0 1px #f57f17';
                mark.style.zIndex = 'auto';
            }
        });

        notifyPopup();
    }

    function walkDOMAndReplace(node, regex) {
        let documentChanged = false;

        // TreeWalker é excelente para processar text nodes rapidamente
        const treeWalker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, {
            acceptNode: function (n) {
                const parent = n.parentNode;
                if (!parent) return NodeFilter.FILTER_REJECT;

                const tagName = parent.tagName;
                if (tagName === 'SCRIPT' || tagName === 'STYLE' || tagName === 'NOSCRIPT' || tagName === 'TEXTAREA') {
                    return NodeFilter.FILTER_REJECT;
                }
                if (parent.tagName === 'MARK' && parent.classList.contains(highlightClass)) {
                    return NodeFilter.FILTER_REJECT;
                }
                if (!n.nodeValue.trim()) {
                    return NodeFilter.FILTER_REJECT;
                }
                return NodeFilter.FILTER_ACCEPT;
            }
        }, false);

        const nodesToProcess = [];
        let currentNode;
        while ((currentNode = treeWalker.nextNode())) {
            nodesToProcess.push(currentNode);
        }

        for (let n of nodesToProcess) {
            const text = n.nodeValue;
            regex.lastIndex = 0;
            if (regex.test(text)) {
                regex.lastIndex = 0;
                let match;
                let lastIndex = 0;
                const fragment = document.createDocumentFragment();
                let hasMatch = false;

                while ((match = regex.exec(text)) !== null) {
                    hasMatch = true;
                    if (match.index > lastIndex) {
                        fragment.appendChild(document.createTextNode(text.substring(lastIndex, match.index)));
                    }
                    const mark = document.createElement('mark');
                    mark.className = highlightClass;
                    mark.textContent = match[0];
                    fragment.appendChild(mark);
                    lastIndex = regex.lastIndex;
                }
                if (hasMatch) {
                    if (lastIndex < text.length) {
                        fragment.appendChild(document.createTextNode(text.substring(lastIndex)));
                    }
                    if (n.parentNode) {
                        n.parentNode.replaceChild(fragment, n);
                        documentChanged = true;
                    }
                }
            }
        }
        return documentChanged;
    }

    function doHighlight(terms) {
        clearHighlights();
        currentTerms = terms || [];
        if (currentTerms.length === 0) {
            searchRegex = null;
            return;
        }

        // Salva a string original para recuperar quando abrir denovo
        originalQueryString = currentTerms.map(t => t.includes(" ") ? `(${t})` : t).join(" ");

        const escapedTerms = currentTerms.map(t => createDiacriticRegex(t));
        // Priorizar palavras completas/maiores primeiro para não dar conflito (pular sobreposições)
        escapedTerms.sort((a, b) => b.length - a.length);
        searchRegex = new RegExp(`(${escapedTerms.join('|')})`, 'gi');

        walkDOMAndReplace(document.body, searchRegex);

        matchesList = Array.from(document.querySelectorAll(`mark.${highlightClass}`));
        if (matchesList.length > 0) {
            currentMatchIndex = 0;
            updateActiveHighlight();
        } else {
            notifyPopup();
        }
    }

    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === "search") {
            doHighlight(request.terms);
            sendResponse({ status: "ok" });
        } else if (request.action === "clear") {
            clearHighlights();
            sendResponse({ status: "ok" });
        } else if (request.action === "next") {
            if (matchesList.length > 0) {
                currentMatchIndex = (currentMatchIndex + 1) % matchesList.length;
                updateActiveHighlight();
            }
            sendResponse({ status: "ok" });
        } else if (request.action === "prev") {
            if (matchesList.length > 0) {
                currentMatchIndex = (currentMatchIndex - 1 + matchesList.length) % matchesList.length;
                updateActiveHighlight();
            }
            sendResponse({ status: "ok" });
        } else if (request.action === "getState") {
            sendResponse({
                current: matchesList.length > 0 ? currentMatchIndex + 1 : 0,
                total: matchesList.length,
                query: originalQueryString
            });
        }
        return true; // Asynchronous listener
    });

    let isMutating = false;

    // Analisa elementos dinâmicos (menus, modais, etc)
    const observer = new MutationObserver((mutations) => {
        if (currentTerms.length === 0 || !searchRegex || isMutating) return;

        let nodesToProcess = [];

        for (const mutation of mutations) {
            if (mutation.type === 'childList') {
                mutation.addedNodes.forEach(node => {
                    if (node.nodeType === Node.ELEMENT_NODE) {
                        if (node.tagName === 'MARK' && node.classList.contains(highlightClass)) return;
                        nodesToProcess.push(node);
                    } else if (node.nodeType === Node.TEXT_NODE) {
                        if (node.parentNode) {
                            nodesToProcess.push(node.parentNode);
                        }
                    }
                });
            }
        }

        let changed = false;
        isMutating = true;
        nodesToProcess.forEach(node => {
            if (document.body.contains(node)) {
                if (walkDOMAndReplace(node, searchRegex)) {
                    changed = true;
                }
            }
        });
        isMutating = false;

        // Restabelecer lista caso novos itens foram adicionados
        if (changed) {
            matchesList = Array.from(document.querySelectorAll(`mark.${highlightClass}`));
            updateActiveHighlight(true);
        }
    });

    observer.observe(document.body, { childList: true, subtree: true });
}
