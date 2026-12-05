# Checked `hashlib` library, backed by Brython's bundled CryptoJS hashes
# through the JavaScript hashlib bridge (hashlib-bridge.ts).


def __hvy_hashlib_hex__(data):
    if isinstance(data, str):
        raise TypeError("Strings must be encoded before hashing")
    # The base operation reads the underlying buffer, so a subclass overriding
    # hex() cannot choose what reaches the JavaScript bridge.
    if isinstance(data, bytes):
        return bytes.hex(data)
    if isinstance(data, bytearray):
        return bytearray.hex(data)
    raise TypeError("object supporting the buffer API required")


class __HvyHashlibHash__:
    def __init__(self, name, hasher):
        self.name = name
        self.__hasher = hasher
        self.digest_size = int(hasher.digestSize)
        self.block_size = int(hasher.blockSize)

    def update(self, data):
        self.__hasher.update(__hvy_hashlib_hex__(data))

    def hexdigest(self):
        return str(self.__hasher.hexdigest())

    def digest(self):
        return bytes.fromhex(self.hexdigest())

    def copy(self):
        return __HvyHashlibHash__(self.name, self.__hasher.copy())

    def __repr__(self):
        return "<" + self.name + " _hashlib.HASH object>"


class __HvyHashlibModule__:
    algorithms_guaranteed = frozenset(["md5", "sha1", "sha224", "sha256", "sha384", "sha512"])
    algorithms_available = algorithms_guaranteed

    def new(self, name, data=b"", *, usedforsecurity=True):
        algorithm = str(name).lower()
        if not __hvy_globals__.hashlib.isAlgorithm(algorithm):
            raise ValueError("unsupported hash type " + str(name))
        result = __HvyHashlibHash__(algorithm, __hvy_globals__.hashlib.create(algorithm))
        result.update(data)
        return result

    def md5(self, data=b"", *, usedforsecurity=True):
        return self.new("md5", data)

    def sha1(self, data=b"", *, usedforsecurity=True):
        return self.new("sha1", data)

    def sha224(self, data=b"", *, usedforsecurity=True):
        return self.new("sha224", data)

    def sha256(self, data=b"", *, usedforsecurity=True):
        return self.new("sha256", data)

    def sha384(self, data=b"", *, usedforsecurity=True):
        return self.new("sha384", data)

    def sha512(self, data=b"", *, usedforsecurity=True):
        return self.new("sha512", data)
