// Datos de KUNNA (se leen del .env)
const KUNNA_URL = process.env.KUNNA_URL;
const KUNNA_ALIAS = process.env.KUNNA_ALIAS;
const TOKEN = process.env.TOKEN;

const MAGNITUDE = 'electricityfacility';
const UN_DIA = 24 * 60 * 60 * 1000;

// Calcular la fecha a predecir y el rango de días que hay que pedir a KUNNA
function getTimeRange() {
    const ahora = new Date();

    // Si son las 23 o más predecimos mañana; si no, hoy
    const predictionDate = new Date(Date.UTC(
        ahora.getFullYear(), ahora.getMonth(), ahora.getDate()
    ));
    if (ahora.getHours() >= 23) {
        predictionDate.setUTCDate(predictionDate.getUTCDate() + 1);
    }

    // Pedimos los tres días anteriores (end no se incluye)
    const end = new Date(predictionDate);
    const start = new Date(end.getTime() - 3 * UN_DIA);

    return { start, end, predictionDate };
}

// Pedir a KUNNA el consumo total de cada día del rango
async function fetchKunna(timeStart, timeEnd) {
    const headers = {
        'Content-Type': 'application/json',
        'x-token-open-api': TOKEN
    };

    const body = {
        time_range: {
            start: timeStart.toISOString(),
            end: timeEnd.toISOString()
        },
        aggregation: {
            operations: 'sum',
            interval_minutes: 1440,
            group_by: 'device_id'
        },
        filters: [
            { field: 'device_id', values: [KUNNA_ALIAS] },
            { field: 'magnitude', values: [MAGNITUDE] }
        ],
        export_format: 'json'
    };

    const response = await fetch(KUNNA_URL, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(body)
    });

    if (!response.ok) {
        throw new Error(`KUNNA_BAD_STATUS:${response.status}`);
    }

    return await response.json();
}

// Quedarnos con la fecha y el consumo de cada día
function processMeasurements(data) {
    // Extraer los registros de la respuesta
    const records = data?.data?.records;
    if (!Array.isArray(records)) {
        throw new Error('KUNNA_INVALID_RESULT');
    }

    // Transformar los registros
    const measurements = records.map(record => ({
        timestamp: record.timestamp,
        consumption: record.value
    }));

    // Ordenar del más reciente al más antiguo
    measurements.sort((a, b) =>
        new Date(b.timestamp) - new Date(a.timestamp)
    );

    // Validar que tenemos los tres días necesarios
    if (measurements.length < 3) {
        throw new Error(
            `Se necesitan 3 días y KUNNA ha devuelto ${measurements.length}`
        );
    }

    // Devolver las medidas procesadas
    return measurements.slice(0, 3);
}

// Construir el vector de siete features (orden del contrato)
function buildFeatures(measurements, predictionDate) {
    const consumo_t = measurements[0].consumption;
    const consumo_t_1 = measurements[1].consumption;
    const consumo_t_2 = measurements[2].consumption;

    // JavaScript no numera igual que Python/Pandas
    const hora = predictionDate.getUTCHours();
    const dia_semana = (predictionDate.getUTCDay() + 6) % 7; // lunes = 0
    const mes = predictionDate.getUTCMonth() + 1;            // 1-12
    const dia_mes = predictionDate.getUTCDate();

    return [consumo_t, consumo_t_1, consumo_t_2, hora, dia_semana, mes, dia_mes];
}

async function acquireSample() {

    const timeRange = getTimeRange();

    // TODO 1: Obtener los datos desde KUNNA.
    const data = await fetchKunna(timeRange.start, timeRange.end);

    // TODO 2: Procesar los datos recibidos.
    const measurements = processMeasurements(data);
    console.log('Medidas:', measurements);

    // TODO 3: Construir el vector de siete features.
    const features = buildFeatures(
        measurements,
        timeRange.predictionDate
    );
    console.log('Features:', features);

    // TODO 4: Devolver la muestra completa.
    return {
        source: "KUNNA",
        deviceId: process.env.KUNNA_ALIAS,
        magnitude: "electricityfacility",
        metric: "kWh",
        timeStart: timeRange.start,
        timeEnd: timeRange.end,
        predictionDate: timeRange.predictionDate,
        measurements: measurements,
        features: features,
        featureCount: features.length
    };
}

module.exports = {
    acquireSample
};