# "le code secret est caché, personnne ne peut le déchiffrer"
code_secret = "plorevav{synt}"

# correspondance de référence pour le codage/décodage
alphabet = str.maketrans('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
   'NOPQRSTUVWXYZABCDEFGHIJKLMnopqrstuvwxyzabcdefghijklm')

def decode_secret(secret):
	# Fonction de décodage ROT13
	return secret.translate(alphabet)

print(decode_secret("plorevav{synt}"))
