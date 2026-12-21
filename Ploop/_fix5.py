import pathlib

# Fix specific remaining broken strings by exact context.
# We avoid blind global replacement of the replacement char.

fixes = {
    "src/app/pages/location-sensors/location-sensors.page.ts": [
        ("Obteniendo ubicaci�n...", "Obteniendo ubicación..."),
        ("ubicaci�n actual", "ubicación actual"),
        ("Ubicaci�n actual", "Ubicación actual"),
        ("Error al obtener ubicaci�n", "Error al obtener ubicación"),
        ("aceler�metro", "acelerómetro"),
        ("Aceler�metro", "Acelerómetro"),
        ("Precisi�n", "Precisión"),
        ("precisi�n", "precisión"),
        ("actualizaci�n", "actualización"),
        ("demostraci�n", "demostración"),
        ("Demostraci�n", "Demostración"),
        ("comparaci�n", "comparación"),
        ("posici�n", "posición"),
        ("f�rmula", "fórmula"),
        ("c�rculo", "círculo"),
        ("ObtǸn", "Obtén"),
        ("obtǸn", "obtén"),
        ("m�s", "más"),
        ("aqu�", "aquí"),
        ("est�", "está"),
    ],
    "src/app/pages/search/search.page.html": [
        ("Ploop mostrarǭ aqu� �nicamente dispositivos descubiertos por una conexi�n local compatible.", 
         "Ploop mostrará aquí únicamente dispositivos descubiertos por una conexión local compatible."),
        ("b�squeda", "búsqueda"),
        ("B�squeda", "Búsqueda"),
        ("conexi�n", "conexión"),
        ("aqu�", "aquí"),
        ("�nicamente", "únicamente"),
        ("mostrarǭ", "mostrará"),
    ],
    "src/app/pages/profile/profile.page.html": [
        ("��C��mo te llamas?", "¿Cómo te llamas?"),
        ("QuiǸn eres", "Quién eres"),
        ("cǭmo", "cómo"),
        ("PequeǸo", "Pequeño"),
        ("pequeǸo", "pequeño"),
        ("informaci��n", "información"),
        ("Est�s", "Estás"),
        ("est�s", "estás"),
        ("conexi��n local estǸ disponible.", "conexión local esté disponible."),
        ("conexi��n", "conexión"),
        ("estǸ", "esté"),
    ],
    "src/app/pages/chat/chat.page.html": [
        ("Conexi��n", "Conexión"),
        ("conexi��n", "conexión"),
        ("enviarǭn", "enviarán"),
        ("Aǧn", "Aún"),
        ("aǧn", "aún"),
        ("conversaci��n", "conversación"),
        ("mǭs", "más"),
        ("aqu��", "aquí"),
        ("Aqu��", "Aquí"),
        ("ǧnicamente", "únicamente"),
        ("Env��a", "Envía"),
        ("informaci��n", "información"),
        ("Sesi��n", "Sesión"),
        ("todav��a", "todavía"),
        ("estǭ", "está"),
        ("bǧsqueda", "búsqueda"),
    ],
    "src/app/pages/chat/chat.page.ts": [
        ("conexi��n", "conexión"),
        ("Conexi��n", "Conexión"),
        ("Sesi��n", "Sesión"),
        ("todav��a", "todavía"),
        ("estǭ", "está"),
        ("bǧsqueda", "búsqueda"),
        ("Aǧn", "Aún"),
        ("aǧn", "aún"),
        ("Env��a", "Envía"),
        ("mǭs", "más"),
        ("aqu��", "aquí"),
        ("Aqu��", "Aquí"),
        ("ǧnicamente", "únicamente"),
        ("est�", "está"),
        ("Est� activa", "Está activa"),
        ("conexi�n", "conexión"),
    ],
    "src/app/pages/connection/connection.page.html": [
        ("Conexi��n", "Conexión"),
        ("conexi��n", "conexión"),
        ("Sesi��n", "Sesión"),
        ("todav��a", "todavía"),
        ("estǭ", "está"),
        ("bǧsqueda", "búsqueda"),
        ("Aǧn", "Aún"),
        ("aǧn", "aún"),
        ("est�", "está"),
        ("conexi�n", "conexión"),
    ],
    "src/app/pages/main/main.page.html": [
        ("Aǧn no hay conversaciones", "Aún no hay conversaciones"),
        ("aparecerǭn aqu��", "aparecerán aquí"),
        ("Tǧ:", "Tú:"),
        ("conexi�n", "conexión"),
        ("Ubicaci�n", "Ubicación"),
    ],
    "src/app/pages/main/main.page.ts": [
        ("conexi��n", "conexión"),
        ("conexi�n", "conexión"),
        ("Ubicaci�n", "Ubicación"),
    ],
    "src/app/pages/settings/settings.page.ts": [
        ("Ubicaci�n", "Ubicación"),
        ("ubicaci�n", "ubicación"),
        ("conexi�n", "conexión"),
    ],
    "src/app/pages/settings/settings.page.html": [
        ("Ubicaci�n", "Ubicación"),
        ("ubicaci�n", "ubicación"),
        ("conexi�n", "conexión"),
        ("informaci�n", "información"),
        ("Configuraci�n", "Configuración"),
    ],
    "src/app/pages/location-sensors/location-sensors.page.html": [
        ("Ubicaci�n", "Ubicación"),
        ("ubicaci�n", "ubicación"),
        ("Obteniendo�?�", "Obteniendo…"),
        ("Precisi�n", "Precisión"),
        ("actualizaci�n", "actualización"),
        ("demostraci�n", "demostración"),
        ("Demostraci�n", "Demostración"),
        ("comparaci�n", "comparación"),
        ("posici�n", "posición"),
        ("f�rmula", "fórmula"),
        ("c�rculo", "círculo"),
        ("Aceler�metro", "Acelerómetro"),
        ("aceler�metro", "acelerómetro"),
        ("m/s�", "m/s²"),
    ],
}

base = pathlib.Path('.')
changed = []
for rel, pairs in fixes.items():
    p = base / rel
    if not p.exists():
        print('MISS', rel)
        continue
    s = p.read_text(encoding='utf-8')
    orig = s
    for a, b in pairs:
        s = s.replace(a, b)
    if s != orig:
        p.write_text(s, encoding='utf-8', newline='\n')
        changed.append(rel)
        print('changed', rel)
    else:
        print('same', rel)
print('total changed', len(changed))
