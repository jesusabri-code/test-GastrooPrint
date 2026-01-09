/**
 * Gastroo Print Client - Cliente JavaScript para navegador
 * Conecta con el servidor local de impresión vía WebSocket
 *
 * Uso:
 * const printer = new GastrooPrintClient();
 * await printer.connect();
 * await printer.print({ content: 'Hola Mundo' });
 */

class GastrooPrintClient {
    constructor(options = {}) {
        this.host = options.host || 'localhost';
        this.port = options.port || 9191;
        this.ws = null;
        this.connected = false;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = options.maxReconnectAttempts || 5;
        this.reconnectDelay = options.reconnectDelay || 2000;
        this.callbacks = new Map();
        this.messageId = 0;
        this.onConnectionChange = options.onConnectionChange || null;
        this.autoReconnect = options.autoReconnect !== false;
    }

    /**
     * Conecta al servidor de impresión local
     */
    async connect() {
        return new Promise((resolve, reject) => {
            try {
                const url = `ws://${this.host}:${this.port}/ws`;
                console.log(`[Gastroo Print] Conectando a ${url}...`);

                this.ws = new WebSocket(url);

                this.ws.onopen = () => {
                    console.log('[Gastroo Print] Conectado exitosamente');
                    this.connected = true;
                    this.reconnectAttempts = 0;

                    if (this.onConnectionChange) {
                        this.onConnectionChange(true);
                    }

                    resolve();
                };

                this.ws.onmessage = (event) => {
                    this.handleMessage(event.data);
                };

                this.ws.onerror = (error) => {
                    console.error('[Gastroo Print] Error en WebSocket:', error);

                    if (!this.connected) {
                        reject(new Error('No se pudo conectar al servidor de impresión'));
                    }
                };

                this.ws.onclose = () => {
                    console.log('[Gastroo Print] Conexión cerrada');
                    this.connected = false;

                    if (this.onConnectionChange) {
                        this.onConnectionChange(false);
                    }

                    if (this.autoReconnect && this.reconnectAttempts < this.maxReconnectAttempts) {
                        this.scheduleReconnect();
                    }
                };

            } catch (error) {
                reject(error);
            }
        });
    }

    /**
     * Programa un intento de reconexión
     */
    scheduleReconnect() {
        this.reconnectAttempts++;
        console.log(`[Gastroo Print] Reintentando conexión (${this.reconnectAttempts}/${this.maxReconnectAttempts})...`);

        setTimeout(() => {
            this.connect().catch(err => {
                console.error('[Gastroo Print] Error en reconexión:', err);
            });
        }, this.reconnectDelay);
    }

    /**
     * Maneja mensajes recibidos del servidor
     */
    handleMessage(data) {
        try {
            const message = JSON.parse(data);

            // Si tiene ID, es una respuesta a un comando
            if (message.id && this.callbacks.has(message.id)) {
                const callback = this.callbacks.get(message.id);
                this.callbacks.delete(message.id);
                callback(message);
            } else {
                // Mensaje general del servidor
                console.log('[Gastroo Print] Mensaje del servidor:', message);
            }
        } catch (error) {
            console.error('[Gastroo Print] Error al procesar mensaje:', error);
        }
    }

    /**
     * Envía un comando al servidor y espera respuesta
     */
    sendCommand(command, data = {}) {
        return new Promise((resolve, reject) => {
            if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
                reject(new Error('No conectado al servidor de impresión'));
                return;
            }

            const messageId = ++this.messageId;
            const message = {
                id: messageId,
                command,
                ...data
            };

            // Guardar callback para la respuesta
            this.callbacks.set(messageId, (response) => {
                if (response.status === 'success') {
                    resolve(response);
                } else {
                    reject(new Error(response.message || 'Error desconocido'));
                }
            });

            // Enviar mensaje
            this.ws.send(JSON.stringify(message));

            // Timeout de 30 segundos
            setTimeout(() => {
                if (this.callbacks.has(messageId)) {
                    this.callbacks.delete(messageId);
                    reject(new Error('Timeout: El servidor no respondió'));
                }
            }, 30000);
        });
    }

    /**
     * Imprime contenido
     * @param {Object} options - Opciones de impresión
     * @param {string} options.content - Contenido a imprimir
     * @param {string} options.type - Tipo: 'text', 'html', 'pdf', 'escpos'
     * @param {string} options.printer - Nombre de la impresora (opcional)
     * @param {Object} options.options - Opciones adicionales
     */
    async print({ content, type = 'text', printer = null, options = {} }) {
        return this.sendCommand('print', {
            content,
            type,
            printer,
            options
        });
    }

    /**
     * Imprime texto simple
     */
    async printText(text, printer = null) {
        return this.print({
            content: text,
            type: 'text',
            printer
        });
    }

    /**
     * Imprime HTML
     */
    async printHTML(html, printer = null) {
        return this.print({
            content: html,
            type: 'html',
            printer
        });
    }

    /**
     * Imprime comandos ESC/POS para impresoras térmicas
     * @param {Array} commands - Array de comandos ESC/POS
     */
    async printESCPOS(commands, printer = null) {
        return this.print({
            content: commands,
            type: 'escpos',
            printer
        });
    }

    /**
     * Imprime un ticket térmico de ejemplo
     */
    async printThermalReceipt(data) {
        const commands = [
            { type: 'text_center', data: data.restaurantName || 'GASTROO' },
            { type: 'text_center', data: data.address || '' },
            { type: 'newline' },
            { type: 'line' },
            { type: 'text', data: `Fecha: ${data.date || new Date().toLocaleDateString()}` },
            { type: 'text', data: `Hora: ${data.time || new Date().toLocaleTimeString()}` },
            { type: 'text', data: `Pedido: #${data.orderNumber || '0000'}` },
            { type: 'line' },
            { type: 'newline' }
        ];

        // Agregar items
        if (data.items && data.items.length > 0) {
            data.items.forEach(item => {
                commands.push({
                    type: 'text',
                    data: `${item.quantity}x ${item.name}`
                });
                commands.push({
                    type: 'text',
                    data: `    $${item.price.toFixed(2)}`
                });
            });

            commands.push({ type: 'newline' });
            commands.push({ type: 'line' });
        }

        // Totales
        commands.push({
            type: 'text_bold',
            data: `TOTAL: $${(data.total || 0).toFixed(2)}`
        });

        commands.push({ type: 'newline', count: 2 });
        commands.push({ type: 'text_center', data: '¡Gracias por su compra!' });
        commands.push({ type: 'newline', count: 3 });
        commands.push({ type: 'cut' });

        // Abrir cajón si se especifica
        if (data.openDrawer) {
            commands.push({ type: 'drawer' });
        }

        return this.printESCPOS(commands, data.printer);
    }

    /**
     * Obtiene lista de impresoras disponibles
     */
    async getPrinters() {
        return this.sendCommand('get_printers');
    }

    /**
     * Establece la impresora predeterminada
     */
    async setDefaultPrinter(printerName) {
        return this.sendCommand('set_default_printer', {
            printer_name: printerName
        });
    }

    /**
     * Verifica si el servidor está activo
     */
    async ping() {
        return this.sendCommand('ping');
    }

    /**
     * Cierra la conexión
     */
    disconnect() {
        this.autoReconnect = false;
        if (this.ws) {
            this.ws.close();
            this.ws = null;
        }
        this.connected = false;
    }

    /**
     * Verifica si está conectado
     */
    isConnected() {
        return this.connected && this.ws && this.ws.readyState === WebSocket.OPEN;
    }
}

// Exportar para uso en módulos
if (typeof module !== 'undefined' && module.exports) {
    module.exports = GastrooPrintClient;
}
